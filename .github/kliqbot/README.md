# Kliqbot OpenSEO operations

Production runs at https://seo.kliqbot.com. OpenSEO's Alchemy stack owns the app
Workers, D1, KV, app R2, Access policy and custom domain in stage **selfhost**.
The fork adds GitHub automation. Keep upstream application files aligned with
the released tag, and merge update PRs with a merge commit to preserve ancestry.

## GitHub

- The release check runs on main daily at 13:23 UTC and can be run manually.
  Set **UPSTREAM_SYNC_TOKEN** in **kliqbot-upstream** to an expiring, fine-grained
  GitHub token for Kliqbot/open-seo with Contents, Pull requests and Workflows
  set to Read and write. Accept any organization approval required by GitHub.
- Review the stable release PR and wait for **Validate self-host build**.
  After merging, dispatch **Kliqbot deploy OpenSEO** on main. The workflow
  validates the selected commit before asking the **kliqbot-production**
  reviewer to approve it. Dispatch handles the initial deployment as well.
- The production environment has **DOPPLER_TOKEN**, a read-only service token
  for the dedicated **kliqbot-openseo / prd** config.

## Doppler production config

| Variable                | Value or source                                                              |
| ----------------------- | ---------------------------------------------------------------------------- |
| CLOUDFLARE_ACCOUNT_ID   | ID of the account that owns kliqbot.com                                      |
| CLOUDFLARE_API_TOKEN    | Dedicated account token for the Alchemy self-host deploy and Wrangler backup |
| ACCESS_ALLOWED_EMAILS   | Comma-separated Cloudflare Access sign-in emails                             |
| TREG_API_TOKEN          | API token from the Kliqbot Treg team                                         |
| OPENAI_API_KEY          | OpenAI project API key                                                       |
| OPENAI_MODEL            | gpt-5.6-luna                                                                 |
| OPENAI_REASONING_EFFORT | high                                                                         |

The workflow forwards the OpenAI model and credential through OpenSEO's existing
AI settings and prepares its installed client for the official OpenAI Responses
API. The reasoning setting is applied on deployment. Luna
supports none, low, medium, high, xhigh, and max. An unset setting defaults
to high.

The Cloudflare token needs Account Settings Read, Workers Scripts Write,
Workers KV Storage Write, D1 Write, Workers R2 Storage Write, Workflows Write,
Secrets Store Write, Access Apps and Policies Write, and
Access: Organizations Read on the deployment account. Scope Zone Read and
Workers Routes Write to kliqbot.com. Review
OpenSEO's guide and the Alchemy SDK requirements when rotating the token.
Cloudflare state stays in the account's Alchemy state store. Keep the same
Cloudflare account, stage, and state on every release. The first deployment
bootstraps it when no state Worker or OpenSEO deployment exists.

## Backup and verification

Upgrades require a Time Travel bookmark and an SQL export verified after upload
to the private **open-seo-d1-backups** R2 bucket. The deployment summary records
the object and checksum. The first installation has no database to export.
Backups stay in R2 until deliberately removed. Database restore requires a
separate decision because it can discard writes. Test an export in a separate
D1 database before a production restore.

The approved deployment first checks direct OpenAI streaming and tool calls
with synthetic input. It then checks the Worker custom domain, reads the migrated D1 projects
table, and verifies that both public hostnames enforce the Access login. After
signing in, open **/api/health** and look for status **ok** and the deployed
version. Check one SEO lookup through Treg and one SAM prompt through OpenAI to
verify the provider credentials after the initial deployment or a rotation.
