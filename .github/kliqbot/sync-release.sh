#!/usr/bin/env bash
set -euo pipefail

upstream=every-app/open-seo
repo=Kliqbot/open-seo
tag=$(gh api "repos/$upstream/releases/latest" --jq 'select(.draft == false and .prerelease == false) | .tag_name')
current=$(node -p 'require("./package.json").version')
stable='^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$'
if [[ "$tag" != v* || ! "${tag#v}" =~ $stable || ! "$current" =~ $stable ]]; then
  echo "::error::Expected stable x.y.z release and package versions."
  exit 1
fi
latest="${tag#v}"
if [[ "$latest" == "$current" || "$(printf '%s\n%s\n' "$latest" "$current" | sort -V | tail -n 1)" == "$current" ]]; then
  printf 'Current v%s, latest stable %s. No update needed.\n' "$current" "$tag"
  exit 0
fi

branch="upstream-release/$tag"
prs=$(gh api --method GET "repos/$repo/pulls" -f state=all -f base=main -f "head=Kliqbot:$branch" --jq '.[].html_url')
if [[ -n "$prs" ]]; then
  printf 'An update PR already exists for %s:\n%s\n' "$tag" "$prs"
  exit 0
fi
: "${UPSTREAM_SYNC_TOKEN:?Set UPSTREAM_SYNC_TOKEN in the kliqbot-upstream GitHub environment.}"

git fetch --no-tags "https://github.com/$upstream.git" "refs/tags/$tag"
release=$(git rev-parse 'FETCH_HEAD^{commit}')

export GH_TOKEN="$UPSTREAM_SYNC_TOKEN"
gh auth setup-git
existing=$(git ls-remote --heads origin "refs/heads/$branch")
if [[ -z "$existing" ]]; then
  git config user.name 'Kliqbot OpenSEO release automation'
  git config user.email '41898282+github-actions[bot]@users.noreply.github.com'
  git merge --no-ff --no-edit "$release"
  candidate=HEAD
else
  git fetch --no-tags origin "refs/heads/$branch"
  candidate=$(git rev-parse 'FETCH_HEAD^{commit}')
  if ! git merge-base --is-ancestor "$release" "$candidate"; then
    echo "::error::Existing branch $branch does not contain the upstream release commit."
    exit 1
  fi
fi

package_version=$(git show "$candidate:package.json" | node -p 'JSON.parse(require("node:fs").readFileSync(0,"utf8")).version')
if [[ "$package_version" != "$latest" ]]; then
  echo "::error::The update branch package version does not match the release tag."
  exit 1
fi
if [[ -z "$existing" ]]; then
  git push origin "HEAD:refs/heads/$branch"
fi

gh pr create --repo "$repo" --base main --head "$branch" \
  --title "Update OpenSEO to $tag" \
  --body "Merge the stable upstream OpenSEO release [$tag](https://github.com/$upstream/releases/tag/$tag). Review upstream changes and validate the self-host build before merging. Production deployment requires separate approval."
