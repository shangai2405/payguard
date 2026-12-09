# PayGuard privacy policy

Last updated: 9 December 2026

PayGuard is a Forge app for Bitbucket Cloud. It runs entirely on Atlassian Forge; there is no PayGuard server outside Atlassian.

## What PayGuard reads
- Pull request details, diffs and the contents of changed files in repositories where it is installed, through the Bitbucket API. It reads these only to analyse the pull request.

## What PayGuard stores
- Per-repository PayGuard settings (whether to block on high risk, extra payment paths, disabled checks).
- The latest analysis report for each pull request (findings with short code snippets, file names and line numbers), so the pull request card loads quickly.

This data is kept in Forge storage inside Atlassian's infrastructure. PayGuard does not store Atlassian account IDs, names, email addresses or other personal data, and it does not send any data to third parties.

## What PayGuard writes
- A pull request comment containing the report, only when a user presses "Post report as comment".

## Deleting data
Uninstalling PayGuard from the workspace removes its access to your repositories. Stored settings and reports are handled by Atlassian Forge storage under Atlassian's data retention rules; to ask for them to be deleted sooner, open an issue (link below).

## Contact
Questions or requests: open an issue at https://github.com/shangai2405/payguard/issues
