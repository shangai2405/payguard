# PayGuard

PayGuard is a Forge app for **Bitbucket Cloud** that reviews pull requests touching payment code and flags the failure modes reviewers usually miss: charges without idempotency keys, webhooks that skip signature checks or get processed twice, payment calls with no timeout, retries with no backoff, money stored as floats, and payment status or amounts trusted from the browser.

For every finding it explains why it matters, how to fix it, and **the failure scenario to test before merging** (for example "fire the same request twice in parallel and confirm exactly one charge exists").

## What's in the app

| Where in Bitbucket | Module | What it does |
| --- | --- | --- |
| Pull request → merge checks | `bitbucket:mergeCheck` | Runs on every push (`on-code-pushed`) and at merge (`on-merge`). Fails when high-risk issues are found (configurable). |
| Pull request → right sidebar | `bitbucket:repoPullRequestCard` | Risk level, score, counts and the top 3 findings. Buttons to re-scan and to post the full report as a PR comment. |
| Pull request → Overview tab | `bitbucket:repoPullRequestOverviewPanel` | Full report: each finding with code snippet, why it matters, fix and test to run. |
| Repository settings → PayGuard | `bitbucket:repoSettingsMenuPage` | Turn blocking on/off, add extra payment paths, switch individual checks off. |

### Checks

| ID | Check | Severity |
| --- | --- | --- |
| PG001 | Live payment secret committed (`sk_live_`, `rzp_live_`, `whsec_`…) | High |
| PG002 | Charge/refund/payout call without an idempotency key | High |
| PG003 | Webhook handler without signature verification | High |
| PG004 | Webhook events not de-duplicated | Medium |
| PG005 | Outbound payment request without a timeout | Medium |
| PG006 | Retry loop without backoff (High if it retries a charge with no idempotency key) | Medium/High |
| PG007 | Money handled as a floating-point number | Medium |
| PG008 | Payment error silently swallowed | Medium |
| PG009 | Card data or whole payment payloads written to logs | Medium |
| PG010 | Payment status trusted from the client (`?status=success`) | High |
| PG011 | Charge amount taken from the request | Medium |

Checks work on JavaScript/TypeScript, Python, Go and (partly) Java code, and recognise Stripe, Razorpay and PayPal call patterns plus their REST endpoints.

### How it works

1. Loads the pull request and its unified diff from the Bitbucket REST API (following Bitbucket's diff redirect if needed).
2. Decides which changed files are payment code (by path, by content, or by paths you configure). Test files, lockfiles and vendored code are skipped.
3. Fetches the **full new version** of up to 8 payment files, so a fix that lives outside the diff (say, an idempotency key set in a helper at the top of the file) is taken into account.
4. Runs the checks only against **lines added in this pull request**, so old code doesn't create noise.
5. Scores the result (high = 30, medium = 12, low = 4, capped at 100), stores it per pull request and commit in Forge storage, and returns the merge check result.

PayGuard uses pattern-based static checks, not an LLM, so results are deterministic and run inside Forge with no data leaving Atlassian. The trade-off is that it can miss problems and occasionally flag safe code; findings are prompts for review.

## Project layout

```
manifest.yml               Forge modules, scopes and runtime
src/index.ts               Merge check handler and UI resolvers
src/scan.ts                Fetch diff + files, analyse, cache per commit
src/bitbucket.ts           Bitbucket REST calls
src/storage.ts             Settings and report storage (Forge KVS)
src/analyzer/              Diff parser, the 11 checks, scoring and formatting (no Forge dependencies)
src/frontend/              UI Kit: PR card, PR overview panel, settings page
test/                      28 unit tests (analyzer + Forge handlers with mocked APIs)
demo/                      Demo shop repo with a risky branch and a hardened branch
```

## Run the tests

```bash
npm install
npm test           # vitest
npm run typecheck  # tsc --noEmit
```

## Deploy it (you need to do this on your own machine)

1. Install Node.js 22 or 24 and the Forge CLI: `npm install -g @forge/cli`
2. Create an Atlassian API token at https://id.atlassian.com/manage-profile/security/api-tokens, then run `forge login`.
3. In this folder: `npm install`
4. `forge register` gives the app its own ID (it rewrites `app.id` in `manifest.yml`).
5. `forge deploy -e production`
6. `forge install -e production`, choose **Bitbucket**, and pick your workspace. Forge apps need a workspace (team) rather than a personal account.
7. Turn the merge check on:
   - Workspace settings → enable custom merge checks (admin only).
   - Repository settings → Merge checks → add **PayGuard payment-risk check**. Marking it *required* (Bitbucket Premium) makes it block merges; otherwise it runs as an informational check.
8. Create the judges' installation link: developer console → your app → Distribution → enable sharing, and copy the link. See https://developer.atlassian.com/platform/forge/distribute-your-apps/#start-sharing-your-app

While developing, `forge tunnel` runs your local code against the installed app and `forge logs` shows function logs.

## Demo repository

`demo/setup-demo-repo.sh` builds a tiny Express shop with three branches:

- `main`: no payment code
- `feature/quick-checkout`: Stripe checkout, webhook and success page written the quick way (PayGuard reports 4 high and 7 medium issues)
- `feature/safe-checkout`: the same features written safely (PayGuard reports nothing)

```bash
# 1. Create an empty repository in Bitbucket, e.g. payguard-demo-shop
# 2. Then:
./demo/setup-demo-repo.sh ~/payguard-demo-shop https://bitbucket.org/<workspace>/payguard-demo-shop.git
# 3. Open two pull requests into main, one from each feature branch.
```

See `docs/JUDGES.md` for the step-by-step test plan.

## Limitations

- **Bitbucket only.** Forge apps can't combine Bitbucket (workspace) scopes with Jira/Confluence (site) scopes, so creating Jira tasks or a Rovo agent would need a second app. This is listed under "What's next".
- **Blocking needs Premium.** On other plans the merge check runs and shows its result but can't stop a merge.
- Very large diffs are cut at 1.5 MB and the report says so.
- Pattern-based checks: they can miss issues or flag safe code.

## License

MIT
