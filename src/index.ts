import Resolver from '@forge/resolver';
import { mergeCheckMessage, reportToMarkdown } from './analyzer/format';
import { ruleSummaries } from './analyzer/rules';
import type { PayGuardConfig } from './analyzer/types';
import { postPullRequestComment } from './bitbucket';
import { scanPullRequest } from './scan';
import { getConfig, saveConfig } from './storage';

// ---------------------------------------------------------------------------
// Custom merge check (bitbucket:mergeCheck)
// ---------------------------------------------------------------------------

interface MergeCheckEvent {
  workspace: { uuid: string };
  repository: { uuid: string };
  pullrequest: { id: number };
  trigger: { type: string };
}

export async function runMergeCheck(event: MergeCheckEvent): Promise<{ success: boolean; message: string }> {
  const workspaceId = event.workspace.uuid;
  const repoUuid = event.repository.uuid;
  const prId = event.pullrequest.id;

  try {
    // Re-use the report if this exact commit was already scanned (e.g. by the
    // on-code-pushed trigger before an on-merge run).
    const result = await scanPullRequest(workspaceId, repoUuid, prId, 'merge-check', { useCache: true });
    const blocked = result.config.blockOnHigh && result.report.level === 'high';
    return { success: !blocked, message: mergeCheckMessage(result.report, blocked) };
  } catch (err) {
    console.error('PayGuard merge check failed', { prId, trigger: event.trigger?.type, err: String(err) });
    // Fail closed: if PayGuard cannot read the pull request it should not
    // silently approve payment changes. Users can re-run the check.
    return {
      success: false,
      message: 'PayGuard could not analyse this pull request (Bitbucket API error). Re-run the check; if it keeps failing, see the app logs.',
    };
  }
}

// ---------------------------------------------------------------------------
// UI resolvers (PR card, PR overview panel, repository settings page)
// ---------------------------------------------------------------------------

interface ExtensionContext {
  repository?: { uuid?: string };
  pullRequest?: { id?: number };
}

function prFromContext(context: { workspaceId?: string; extension?: ExtensionContext }) {
  const workspaceId = context.workspaceId;
  const repoUuid = context.extension?.repository?.uuid;
  const prId = context.extension?.pullRequest?.id;
  if (!workspaceId || !repoUuid || prId === undefined) {
    throw new Error('PayGuard must be opened from a pull request.');
  }
  return { workspaceId, repoUuid, prId };
}

function repoFromContext(context: { extension?: ExtensionContext }) {
  const repoUuid = context.extension?.repository?.uuid;
  if (!repoUuid) throw new Error('PayGuard settings must be opened from a repository.');
  return repoUuid;
}

const resolver = new Resolver();

// IDs always come from the Forge context, never from the frontend payload,
// so a user cannot ask PayGuard to read a repository they are not viewing.

resolver.define('getReport', async ({ payload, context }) => {
  const { workspaceId, repoUuid, prId } = prFromContext(context);
  const force = Boolean((payload as { force?: boolean } | undefined)?.force);
  const result = await scanPullRequest(workspaceId, repoUuid, prId, 'card', { useCache: !force });
  return {
    report: result.report,
    prTitle: result.prTitle,
    blockOnHigh: result.config.blockOnHigh,
    fromCache: result.fromCache,
  };
});

resolver.define('postComment', async ({ context }) => {
  const { workspaceId, repoUuid, prId } = prFromContext(context);
  const result = await scanPullRequest(workspaceId, repoUuid, prId, 'card', { useCache: true });
  const url = await postPullRequestComment(workspaceId, repoUuid, prId, reportToMarkdown(result.report));
  return { url };
});

resolver.define('getSettings', async ({ context }) => {
  const repoUuid = repoFromContext(context);
  return { config: await getConfig(repoUuid), rules: ruleSummaries() };
});

resolver.define('saveSettings', async ({ payload, context }) => {
  const repoUuid = repoFromContext(context);
  const config = await saveConfig(repoUuid, (payload as { config?: Partial<PayGuardConfig> } | undefined)?.config ?? {});
  return { config };
});

export const handler = resolver.getDefinitions();
