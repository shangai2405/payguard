import api, { assumeTrustedRoute, route, routeFromAbsolute, type Route } from '@forge/api';

/** Bitbucket diffs larger than this are cut at a line boundary and marked truncated. */
export const MAX_DIFF_CHARS = 1_500_000;
/** Full files larger than this are not fetched (diff-only analysis is used instead). */
export const MAX_FILE_CHARS = 300_000;

export interface PullRequestInfo {
  id: number;
  title: string;
  sourceCommit?: string;
  /** Repository the source branch lives in (differs from the target for forks). */
  sourceRepoUuid?: string;
  state?: string;
}

export class BitbucketError extends Error {
  constructor(message: string, readonly status?: number) {
    super(message);
  }
}

async function get(path: Route, accept = 'application/json') {
  return api.asApp().requestBitbucket(path, { headers: { Accept: accept } });
}

export async function getPullRequest(workspaceId: string, repoUuid: string, prId: number | string): Promise<PullRequestInfo> {
  const res = await get(route`/2.0/repositories/${workspaceId}/${repoUuid}/pullrequests/${String(prId)}`);
  if (!res.ok) throw new BitbucketError(`Could not load pull request ${prId} (HTTP ${res.status})`, res.status);
  const pr = await res.json();
  return {
    id: pr.id,
    title: pr.title ?? '',
    sourceCommit: pr.source?.commit?.hash,
    sourceRepoUuid: pr.source?.repository?.uuid,
    state: pr.state,
  };
}

/**
 * Fetches the pull request diff. Bitbucket answers this endpoint with a
 * redirect to the commit-range diff; if the runtime hands us the redirect
 * instead of following it, we follow it ourselves.
 */
export async function getPullRequestDiff(workspaceId: string, repoUuid: string, prId: number | string): Promise<{ diff: string; truncated: boolean }> {
  let res = await get(route`/2.0/repositories/${workspaceId}/${repoUuid}/pullrequests/${String(prId)}/diff`, 'text/plain');

  for (let hops = 0; hops < 3 && res.status >= 300 && res.status < 400; hops++) {
    const location = res.headers.get('location');
    if (!location) break;
    const next = /^https?:\/\//i.test(location) ? routeFromAbsolute(location) : assumeTrustedRoute(location);
    res = await api.asApp().requestBitbucket(next, { headers: { Accept: 'text/plain' } });
  }

  if (!res.ok) throw new BitbucketError(`Could not load the diff for pull request ${prId} (HTTP ${res.status})`, res.status);

  const text = await res.text();
  if (text.length <= MAX_DIFF_CHARS) return { diff: text, truncated: false };
  const cut = text.lastIndexOf('\n', MAX_DIFF_CHARS);
  return { diff: text.slice(0, cut > 0 ? cut : MAX_DIFF_CHARS), truncated: true };
}

/** Returns the file's text at a commit, or undefined if it cannot be read. */
export async function getFileAtCommit(workspaceId: string, repoUuid: string, commit: string, path: string): Promise<string | undefined> {
  const segments = path.split('/');
  if (segments.some((s) => s === '' || s === '.' || s === '..')) return undefined;
  const encodedPath = segments.map(encodeURIComponent).join('/');
  const res = await api
    .asApp()
    .requestBitbucket(
      assumeTrustedRoute(
        `/2.0/repositories/${encodeURIComponent(workspaceId)}/${encodeURIComponent(repoUuid)}/src/${encodeURIComponent(commit)}/${encodedPath}`,
      ),
      { headers: { Accept: 'text/plain' } },
    );
  if (!res.ok) return undefined;
  const text = await res.text();
  return text.length <= MAX_FILE_CHARS ? text : undefined;
}

export async function postPullRequestComment(workspaceId: string, repoUuid: string, prId: number | string, markdown: string): Promise<string | undefined> {
  const res = await api.asApp().requestBitbucket(route`/2.0/repositories/${workspaceId}/${repoUuid}/pullrequests/${String(prId)}/comments`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ content: { raw: markdown } }),
  });
  if (!res.ok) throw new BitbucketError(`Could not post the comment (HTTP ${res.status})`, res.status);
  const body = await res.json();
  return body?.links?.html?.href;
}
