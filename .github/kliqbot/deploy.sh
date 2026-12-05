#!/usr/bin/env bash
set -euo pipefail

for name in CLOUDFLARE_API_TOKEN TREG_API_TOKEN OPENAI_API_KEY; do
  value="${!name:-}"
  if [[ -z "$value" || "$value" =~ [[:space:]] ]]; then
    printf '::error::Set a valid %s in Doppler kliqbot-openseo/prd.\n' "$name"
    exit 1
  fi
  printf '::add-mask::%s\n' "$value"
done
unset value DATAFORSEO_API_KEY
: "${CLOUDFLARE_ACCOUNT_ID:?Set CLOUDFLARE_ACCOUNT_ID in Doppler.}"
: "${ACCESS_ALLOWED_EMAILS:?Set ACCESS_ALLOWED_EMAILS in Doppler.}"
: "${OPENAI_MODEL:?Set OPENAI_MODEL in Doppler.}"
[[ "$CLOUDFLARE_ACCOUNT_ID" =~ ^[a-f0-9]{32}$ ]]
[[ "$OPENAI_MODEL" =~ ^[a-zA-Z0-9][a-zA-Z0-9._:-]*$ ]]
[[ "$ACCESS_ALLOWED_EMAILS" =~ ^[A-Za-z0-9_.+@,%-]+$ ]]
export OPENROUTER_API_KEY="$OPENAI_API_KEY"
export OPENROUTER_MODEL="$OPENAI_MODEL"
export OPENROUTER_BASE_URL=https://api.openai.com/v1
export AUTH_MODE=cloudflare_access CUSTOM_DOMAIN=seo.kliqbot.com
unset POLICY_AUD TEAM_DOMAIN DATABASE_PROVIDER
db=open-seo-db-selfhost
worker=open-seo-selfhost
bucket=open-seo-d1-backups
version=$(node -p 'require("./package.json").version')
base="https://api.cloudflare.com/client/v4/accounts/$CLOUDFLARE_ACCOUNT_ID"
if [[ -e .env.selfhost || -L .env.selfhost ]]; then
  echo '::error::The deployment workspace already contains .env.selfhost.'
  exit 1
fi
umask 077
tmp=$(mktemp -d)
trap 'rm -f -- .env.selfhost; rm -rf -- "$tmp"' EXIT

node .github/kliqbot/prepare-openai-provider.mjs
node .github/kliqbot/check-openai.mjs

cf_get() {
  printf 'header = "Authorization: Bearer %s"\n' "$CLOUDFLARE_API_TOKEN" |
    curl --config - --silent --show-error --fail --max-time 30 "$base/$1"
}

printf '{"account_id":"%s"}\n' "$CLOUDFLARE_ACCOUNT_ID" > "$tmp/wrangler.json"
wrangler() {
  pnpm exec wrangler "$@" --config "$tmp/wrangler.json"
}

databases=$(wrangler d1 list --json)
database_id=$(jq -r --arg name "$db" 'map(select(.name == $name)) | if length > 1 then error("Ambiguous D1 database") else .[0].uuid // empty end' <<< "$databases")
scripts=$(cf_get 'workers/scripts')
has_worker() {
  jq -e --arg id "$1" '.success == true and any(.result[]; .id == $id)' <<< "$scripts" >/dev/null
}

if ! has_worker alchemy-state-store; then
  if [[ -n "$database_id" ]] || has_worker "$worker"; then
    echo '::error::Existing OpenSEO resources with a missing Alchemy state Worker. Recover the state before deploying.'
    exit 1
  fi
  pnpm alchemy cloudflare bootstrap
fi

if [[ -n "$database_id" ]]; then
  wrangler d1 time-travel info "$db" --json > "$tmp/bookmark.json"
  wrangler d1 export "$db" --remote --output "$tmp/backup.sql"
  test -s "$tmp/backup.sql"
  gzip -c "$tmp/backup.sql" > "$tmp/backup.sql.gz"
  key="$db/$(date -u +%Y%m%dT%H%M%SZ)-$GITHUB_RUN_ID-$GITHUB_RUN_ATTEMPT.sql.gz"
  wrangler r2 object put "$bucket/$key" --remote --file "$tmp/backup.sql.gz" --content-type application/gzip
  wrangler r2 object get "$bucket/$key" --remote --file "$tmp/verify.sql.gz"
  cmp "$tmp/backup.sql.gz" "$tmp/verify.sql.gz"
  {
    printf 'D1 backup verified in private R2 at **%s/%s**.\n\n' "$bucket" "$key"
    printf 'SHA-256 %s\n\n' "$(sha256sum "$tmp/backup.sql.gz" | cut -d ' ' -f 1)"
    printf 'D1 Time Travel metadata\n\n'
    printf '    %s\n' "$(jq -c . "$tmp/bookmark.json")"
  } >> "$GITHUB_STEP_SUMMARY"
elif has_worker "$worker"; then
  echo '::error::OpenSEO Worker exists without the expected D1 database. Verify the state before deploying.'
  exit 1
fi

{
  printf 'AUTH_MODE=%s\nCUSTOM_DOMAIN=%s\n' "$AUTH_MODE" "$CUSTOM_DOMAIN"
  printf 'ACCESS_ALLOWED_EMAILS=%s\n' "$ACCESS_ALLOWED_EMAILS"
  printf 'TREG_API_TOKEN=%s\n' "$TREG_API_TOKEN"
  printf 'OPENROUTER_API_KEY=%s\nOPENROUTER_BASE_URL=%s\nOPENROUTER_MODEL=%s\n' \
    "$OPENROUTER_API_KEY" "$OPENROUTER_BASE_URL" "$OPENROUTER_MODEL"
} > .env.selfhost

pnpm deploy:selfhost --yes

bound=$(cf_get "workers/domains?hostname=$CUSTOM_DOMAIN")
jq -e --arg host "$CUSTOM_DOMAIN" --arg name "$worker" \
  '.success == true and any(.result[]; .hostname == $host and .service == $name)' \
  <<< "$bound" >/dev/null

wrangler d1 execute "$db" --remote --json --command 'SELECT 1 FROM projects LIMIT 1' > "$tmp/db-health.json"
jq -e 'type == "array" and length > 0 and all(.[]; .success == true)' "$tmp/db-health.json" >/dev/null

subdomain=$(cf_get 'workers/subdomain' | jq -er '.result.subdomain')
access_domain=$(cf_get 'access/organizations' | jq -er '.result.auth_domain')
access_domain="${access_domain#https://}"
for host in "$CUSTOM_DOMAIN" "$worker.$subdomain.workers.dev"; do
  for attempt in {1..18}; do
    # Cloudflare Access sends the interactive login redirect to HTML clients.
    redirect=$(curl --silent --show-error --output /dev/null --max-time 10 \
      --header 'Accept: text/html' \
      --write-out '%{http_code} %{redirect_url}' "https://$host/api/health" || true)
    if [[ "$redirect" =~ ^30[2378]\ https://"$access_domain"/cdn-cgi/access/login/ ]]; then
      printf 'Verified Access login at %s.\n' "$host"
      break
    fi
    if [[ "$attempt" == 18 ]]; then
      printf '::error::Expected Cloudflare Access login redirect at %s.\n' "$host"
      exit 1
    fi
    sleep 10
  done
done

printf 'OpenSEO v%s deployed. D1 migration query, Worker domain and both Access redirects passed.\n' "$version" >> "$GITHUB_STEP_SUMMARY"
