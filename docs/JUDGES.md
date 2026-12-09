# PayGuard: testing instructions for judges

Setup takes about 10 minutes. You need a Bitbucket Cloud **workspace** (Forge apps can't be installed on a personal account) where you're an admin.

## 1. Install the app

1. Open the installation link from the submission and install PayGuard into your Bitbucket workspace.
2. Allow the requested permissions: read repositories and pull requests, write pull request comments (only used when you press "Post report as comment") and app storage.

## 2. Create the demo repository

The submission's GitHub repo contains `demo/setup-demo-repo.sh`, which builds a small Express shop with two feature branches.

1. In Bitbucket, create an empty repository called `payguard-demo-shop` in the same workspace.
2. On your machine (needs git and bash):

   ```bash
   git clone <PayGuard GitHub repo URL> payguard
   cd payguard
   ./demo/setup-demo-repo.sh ~/payguard-demo-shop https://bitbucket.org/<your-workspace>/payguard-demo-shop.git
   ```

3. In Bitbucket, open two pull requests into `main`:
   - **PR A:** `feature/quick-checkout` → `main` (payment code with common mistakes)
   - **PR B:** `feature/safe-checkout` → `main` (the same features written safely)

## 3. Turn on the merge check

1. Workspace settings → enable custom merge checks.
2. Repository settings for `payguard-demo-shop` → Merge checks → add **PayGuard payment-risk check** for the `main` branch.
   - On Bitbucket Premium you can mark it *required* so it blocks merging. On other plans it still runs and shows its result, it just can't block.
3. Push any commit to each feature branch (or re-run the check from the PR) so it runs with the check switched on.

## 4. What you should see

**PR A (`feature/quick-checkout`)**

- Merge check: fails with "PayGuard blocked this merge: 4 high, 7 medium risks in payment code…"
- Sidebar card "PayGuard": *High risk*, score 100/100, top 3 findings.
- Overview tab → "PayGuard payment-risk report" panel: 11 findings, each with the code line, why it matters, how to fix it, and the failure scenario to test. These include:
  - `src/payments/checkout.js:16`: `stripe.paymentIntents.create` with no idempotency key (High)
  - `src/payments/checkout.js:14`: retry loop without backoff around that charge (escalated to High)
  - `src/payments/webhook.js:7`: webhook without signature verification (High) and without de-duplication (Medium)
  - `src/payments/success.js:6`: order marked paid from `req.query.status` (High)
  - `src/payments/checkout.js:10`: amount taken from `req.body` and parsed as a float (Medium ×2)
- Press **Post report as comment** on the card: the full report appears as a PR comment.

**PR B (`feature/safe-checkout`)**

- Merge check passes: "PayGuard: 3 payment files checked, no risks found."
- Card and panel show *No risks found*.

## 5. Try the settings

Repository settings → **PayGuard**:

- Switch off "Fail the merge check when a high-risk issue is found", save, then press **Re-scan** on PR A. The findings stay but the check no longer fails.
- Untick a check (e.g. PG007 floating-point money), save and re-scan: those findings disappear.
- Add a custom path (e.g. `src/core/`) to have code there treated as payment code.

## Troubleshooting

- **Card says it couldn't scan:** press *Try again*. If it keeps failing, make sure the app is installed in the same workspace as the repository.
- **No merge check listed:** custom merge checks have to be enabled at workspace level first.
