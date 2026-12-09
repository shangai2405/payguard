# PayGuard demo video script (about 4 minutes)

Rules to keep in mind: under 5 minutes, public on YouTube, no copyrighted music, show the app actually working.

Before recording: deploy PayGuard, install it on your Bitbucket workspace, enable the merge check, and open both demo PRs (`feature/quick-checkout` and `feature/safe-checkout`). Make sure both have already been scanned so nothing is loading on camera.

---

## 0:00–0:25 · The problem
**Screen:** `PayGuard-cover.png`, then the risky `checkout.js` diff in Bitbucket.

> "Payment code almost never breaks on the happy path. It breaks when a request times out and gets retried, when a webhook arrives twice, or when someone edits a URL to say the payment succeeded. And code review usually misses this, because the bug is what's *missing* from the diff, not what's in it."

## 0:25–0:45 · What PayGuard is
**Screen:** Bitbucket PR A, the "Add Stripe checkout…" pull request.

> "PayGuard is a Forge app for Bitbucket. When a pull request touches payment code, it checks the new lines for the failure modes that actually cost money, and tells the reviewer what to fix and what to test, right inside the pull request."

## 0:45–1:15 · The merge check
**Screen:** PR A merge checks / sidebar showing the failed PayGuard check.

> "Here's a developer adding Stripe checkout the quick way. As soon as they push, the PayGuard merge check runs and fails: 4 high-risk and 7 medium-risk issues in payment code."

## 1:15–2:30 · The findings
**Screen:** The PayGuard card in the sidebar, then the Overview tab panel. Scroll slowly.

> "The card on the side gives the risk level and the top issues. The full report is on the Overview tab."

Pick three findings and spend about 20 seconds on each:

1. **No idempotency key** (`checkout.js:16`)
   > "This charge has no idempotency key, and it's inside a retry loop with no backoff. If Stripe times out, this loop can charge the customer twice. PayGuard bumps the retry to high for exactly that reason."
2. **Webhook not verified** (`webhook.js:7`)
   > "This webhook trusts whatever is posted to it. Anyone who finds the URL can send a fake 'payment succeeded' event. And there's no de-duplication, so a repeated event would ship the order twice."
3. **Status from the client** (`success.js:6`)
   > "And this one marks the order as paid because the URL says `status=success`. Anyone can type that."

> "Every finding says why it matters, how to fix it, and a specific test to run before merging. That last part comes from our background building a chaos tester for payment integrations."

## 2:30–2:45 · Post as comment
**Screen:** Click **Post report as comment** on the card, then show the comment.

> "One click posts the full report as a PR comment, so the whole team sees it in the review."

## 2:45–3:10 · The safe version passes
**Screen:** PR B (`feature/safe-checkout`): check passed, card shows "No risks found".

> "Same features, written properly: idempotency keys, verified and de-duplicated webhooks, timeouts, backoff, and the amount taken from our own order record. PayGuard passes it. A tool that cries wolf gets switched off, so this matters as much as catching bugs."

## 3:10–3:30 · Settings
**Screen:** Repository settings → PayGuard. Show the toggle, extra paths and check list.

> "Teams can choose whether high-risk issues block the merge, add their own payment folders, and switch off checks they don't need."

## 3:30–3:55 · How it's built
**Screen:** `PayGuard-how-it-works.png`.

> "Under the hood it's a Forge app using Bitbucket's merge check, pull request card, overview panel and settings modules. It reads the diff, fetches the full payment files so fixes outside the diff still count, and runs 11 checks only on the lines the PR added. It works on JavaScript, TypeScript, Python and Go, and knows Stripe, Razorpay and PayPal patterns."

## 3:55–4:15 · Close
**Screen:** Cover image.

> "PayGuard is for any team that takes payments and reviews code in Bitbucket. It turns 'I hope this is fine' into a specific list of things to fix and test before money is on the line. Thanks for watching."

---

**Tips**
- Use a large browser zoom (125–150%) so code is readable.
- Record the screen and voice separately if that's easier, then line them up.
- If you go over 4:30, shorten the settings section first.
