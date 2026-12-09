import { analyzeDiff, candidatePaymentFiles } from './analyzer/analyze';
import type { PayGuardConfig, Report } from './analyzer/types';
import { getFileAtCommit, getPullRequest, getPullRequestDiff } from './bitbucket';
import { configFingerprint, getConfig, getStoredReport, storeReport, type StoredReport } from './storage';

/** At most this many payment files are fetched in full for mitigation checks. */
const MAX_FULL_FILES = 8;

export interface ScanResult extends StoredReport {
  prTitle: string;
  fromCache: boolean;
  config: PayGuardConfig;
}

/**
 * Analyses a pull request: loads the diff, fetches full versions of the
 * payment files (so fixes made elsewhere in a file are seen), runs the rules,
 * and stores the report for the PR card.
 */
export async function scanPullRequest(
  workspaceId: string,
  repoUuid: string,
  prId: number | string,
  trigger: StoredReport['trigger'],
  options: { useCache?: boolean } = {},
): Promise<ScanResult> {
  const [pr, config] = await Promise.all([getPullRequest(workspaceId, repoUuid, prId), getConfig(repoUuid)]);

  if (options.useCache && pr.sourceCommit) {
    const cached = await getStoredReport(repoUuid, prId);
    if (cached && cached.sourceCommit === pr.sourceCommit && cached.configFingerprint === configFingerprint(config)) {
      return { ...cached, prTitle: pr.title, fromCache: true, config };
    }
  }

  const { diff, truncated } = await getPullRequestDiff(workspaceId, repoUuid, prId);

  const fullTexts: Record<string, string> = {};
  if (pr.sourceCommit) {
    const sourceRepo = pr.sourceRepoUuid ?? repoUuid;
    const paths = candidatePaymentFiles(diff, config).slice(0, MAX_FULL_FILES);
    const texts = await Promise.all(
      paths.map((p) => getFileAtCommit(workspaceId, sourceRepo, pr.sourceCommit!, p).catch(() => undefined)),
    );
    paths.forEach((p, i) => {
      const t = texts[i];
      if (t !== undefined) fullTexts[p] = t;
    });
  }

  const report: Report = analyzeDiff(diff, { config, fullTexts, truncated });
  const stored: StoredReport = { report, sourceCommit: pr.sourceCommit, configFingerprint: configFingerprint(config), trigger };
  await storeReport(repoUuid, prId, stored);

  return { ...stored, prTitle: pr.title, fromCache: false, config };
}
