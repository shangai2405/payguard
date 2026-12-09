## Inspiration
Two of us have spent a lot of time building a chaos tester for payment integrations, and the same thing kept coming up: payment code almost never breaks on the happy path. It breaks when a webhook shows up twice, when a request times out and gets retried without an idempotency key, or when a refund hits a case nobody thought about.

The annoying part is that code review doesn't catch this. The diff looks fine, because the problem is what's *missing* from it. So we wanted something that sits in the PR and says "hey, what happens if this call times out?" before it gets merged.

## What it does
PayGuard is a Bitbucket app. When a pull request touches payment code (checkout, refunds, webhooks, anything using Stripe, Razorpay or PayPal), it checks the lines you added for the usual gaps: charges with no idempotency key, webhooks that don't verify signatures or could be processed twice, payment calls with no timeout, retries with no backoff, money stored as floats, and payment status or amounts taken straight from the browser.

It shows up in three places:
- a **merge check** that fails when there's a high-risk issue
- a **sidebar card** on the PR with the risk level and top findings
- a **full report** on the PR's Overview tab

Every finding tells you why it matters, how to fix it, and the exact failure to test before merging, like "send the same webhook three times and make sure the order only ships once." You can also post the whole report as a PR comment with one click.

## How we built it
It's a Forge app using Bitbucket's custom merge check, pull request card, pull request overview panel and repository settings modules, with the UI in UI Kit. When a PR changes, we pull the diff from the Bitbucket API, work out which files are payment code, and fetch the full version of those files so a fix that lives outside the diff still counts. Then we run 11 checks against only the lines the PR added, score the result and cache it per commit in Forge storage.

The checks themselves are a standalone TypeScript module with a diff parser and pattern rules for JavaScript/TypeScript, Python and Go. We tested it against a small demo shop with one "quick" checkout branch and one hardened branch.

## Challenges we ran into
Our first plan was one app that covered Bitbucket, Jira and a Rovo agent. Halfway in, we found out Forge doesn't let one app mix Bitbucket (workspace) permissions with Jira (site) permissions, so we cut it down to a Bitbucket app and did that part properly.

False positives were the other big one. If you only look at the diff, you'll flag a charge as "missing an idempotency key" when the key is actually set in a helper 30 lines up. So PayGuard fetches the full version of each payment file to look for fixes, but only reports problems on lines the PR actually added.

Smaller ones: Bitbucket's PR diff endpoint answers with a redirect, so we handle that ourselves, and Forge storage keys can't contain the curly braces Bitbucket puts around its IDs.

## Accomplishments that we're proud of
On our demo shop, the "quick" checkout branch gets 11 findings (4 high, 7 medium), and the hardened version of the exact same features gets zero. That second result matters to us as much as the first: a tool that cries wolf gets switched off. Every finding also comes with a concrete test to run, not just a warning. The whole thing is covered by 28 automated tests.

## What we learned
How Forge apps work on Bitbucket: merge checks, UI Kit and Forge storage. And a lot about writing checks that are strict enough to catch real bugs without burying people in noise.

## What's next for PayGuard
Our original plan included creating Jira tasks for each finding and a Rovo agent you could ask about risky PRs. Forge doesn't let one app use Bitbucket and Jira permissions together, so that needs a companion Jira app. After that: more payment providers, team-specific rules, and a Marketplace listing.
