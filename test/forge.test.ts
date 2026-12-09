import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// --- Mocks for the Forge runtime -------------------------------------------

const store = new Map<string, unknown>();
vi.mock('@forge/kvs', () => ({
  default: {
    get: vi.fn(async (k: string) => {
      if (!/^[a-zA-Z0-9:._\s\-#]+$/.test(k)) throw new Error(`invalid key ${k}`);
      return store.get(k);
    }),
    set: vi.fn(async (k: string, v: unknown) => {
      if (!/^[a-zA-Z0-9:._\s\-#]+$/.test(k)) throw new Error(`invalid key ${k}`);
      store.set(k, JSON.parse(JSON.stringify(v)));
    }),
  },
}));

type Handler = (path: string, init?: { method?: string; body?: string }) => { status: number; body?: string; headers?: Record<string, string> };
let bitbucket: Handler;
const calls: { path: string; method: string; body?: string }[] = [];

function response({ status, body = '', headers = {} }: ReturnType<Handler>) {
  return {
    status,
    ok: status >= 200 && status < 300,
    statusText: '',
    headers: { get: (k: string) => headers[k.toLowerCase()] ?? null },
    text: async () => body,
    json: async () => JSON.parse(body),
  };
}

vi.mock('@forge/api', () => {
  const route = (strings: TemplateStringsArray, ...params: unknown[]) => ({
    value: strings.reduce((acc, s, i) => acc + s + (i < params.length ? encodeURIComponent(String(params[i])) : ''), ''),
  });
  const requestBitbucket = vi.fn(async (r: { value: string }, init?: { method?: string; body?: string }) => {
    calls.push({ path: r.value, method: init?.method ?? 'GET', body: init?.body });
    return response(bitbucket(r.value, init));
  });
  return {
    default: { asApp: () => ({ requestBitbucket }) },
    route,
    routeFromAbsolute: (u: string) => ({ value: u.replace(/^https?:\/\/[^/]+/, '') }),
    assumeTrustedRoute: (u: string) => ({ value: u }),
  };
});

// Resolver mock that just records the defined functions.
const defined: Record<string, (req: { payload?: unknown; context: unknown }) => Promise<unknown>> = {};
vi.mock('@forge/resolver', () => ({
  default: class {
    define(key: string, fn: (req: { payload?: unknown; context: unknown }) => Promise<unknown>) {
      defined[key] = fn;
      return this;
    }
    getDefinitions() {
      return () => undefined;
    }
  },
}));

const { runMergeCheck } = await import('../src/index');

// --- Fake Bitbucket ---------------------------------------------------------

const WS = '{11111111-aaaa-bbbb-cccc-000000000001}';
const REPO = '{22222222-aaaa-bbbb-cccc-000000000002}';
const enc = encodeURIComponent;
const risky = readFileSync(join(__dirname, 'fixtures', 'risky.diff'), 'utf8');
const safe = readFileSync(join(__dirname, 'fixtures', 'safe.diff'), 'utf8');

function fakeBitbucket(opts: { diff: string; commit?: string; redirect?: boolean; files?: Record<string, string>; failDiff?: boolean }): Handler {
  const prBase = `/2.0/repositories/${enc(WS)}/${enc(REPO)}/pullrequests/7`;
  return (path, init) => {
    if (path === prBase) {
      return { status: 200, body: JSON.stringify({ id: 7, title: 'Add checkout', state: 'OPEN', source: { commit: { hash: opts.commit ?? 'abc123' }, repository: { uuid: REPO } } }) };
    }
    if (path === `${prBase}/diff`) {
      if (opts.failDiff) return { status: 500 };
      if (opts.redirect) return { status: 302, headers: { location: `https://api.bitbucket.org/2.0/repositories/ws/repo/diff/ws/repo:abc123%0Ddef456?from_pullrequest_id=7&topic=true` } };
      return { status: 200, body: opts.diff };
    }
    if (path.startsWith('/2.0/repositories/ws/repo/diff/')) return { status: 200, body: opts.diff };
    const src = `/2.0/repositories/${enc(WS)}/${enc(REPO)}/src/${opts.commit ?? 'abc123'}/`;
    if (path.startsWith(src)) {
      const file = decodeURIComponent(path.slice(src.length));
      return opts.files?.[file] !== undefined ? { status: 200, body: opts.files[file] } : { status: 404 };
    }
    if (path === `${prBase}/comments` && init?.method === 'POST') {
      return { status: 201, body: JSON.stringify({ links: { html: { href: 'https://bitbucket.org/ws/repo/pull-requests/7#comment-1' } } }) };
    }
    return { status: 404 };
  };
}

const event = { workspace: { uuid: WS }, repository: { uuid: REPO }, pullrequest: { id: 7 }, trigger: { type: 'on-code-pushed' } };
const prContext = { workspaceId: WS, extension: { repository: { uuid: REPO }, pullRequest: { id: 7 } } };

beforeEach(() => {
  store.clear();
  calls.length = 0;
});

describe('merge check', () => {
  it('fails on the risky pull request and explains why', async () => {
    bitbucket = fakeBitbucket({ diff: risky });
    const result = await runMergeCheck(event);
    expect(result.success).toBe(false);
    expect(result.message).toMatch(/^PayGuard blocked this merge: 4 high, 7 medium risks/);
  });

  it('passes the hardened pull request', async () => {
    bitbucket = fakeBitbucket({ diff: safe });
    expect(await runMergeCheck(event)).toEqual({ success: true, message: 'PayGuard: 3 payment files checked, no risks found.' });
  });

  it('follows the diff redirect when the runtime does not', async () => {
    bitbucket = fakeBitbucket({ diff: risky, redirect: true });
    const result = await runMergeCheck(event);
    expect(result.success).toBe(false);
    expect(calls.some((c) => c.path.startsWith('/2.0/repositories/ws/repo/diff/'))).toBe(true);
  });

  it('only reports (does not block) when blocking is switched off in settings', async () => {
    bitbucket = fakeBitbucket({ diff: risky });
    await defined.saveSettings({ context: { extension: { repository: { uuid: REPO } } }, payload: { config: { blockOnHigh: false } } });
    const result = await runMergeCheck(event);
    expect(result.success).toBe(true);
    expect(result.message).toMatch(/^PayGuard: 4 high/);
  });

  it('fails closed with a clear message when Bitbucket errors', async () => {
    bitbucket = fakeBitbucket({ diff: risky, failDiff: true });
    const result = await runMergeCheck(event);
    expect(result.success).toBe(false);
    expect(result.message).toMatch(/could not analyse/);
  });

  it('uses the full file to see fixes outside the diff', async () => {
    const diff = [
      'diff --git a/src/payments/refund.js b/src/payments/refund.js',
      '--- a/src/payments/refund.js',
      '+++ b/src/payments/refund.js',
      '@@ -20,2 +20,3 @@',
      ' async function refund(order) {',
      '+  return stripe.refunds.create({ payment_intent: order.pi }, opts(order));',
      ' }',
      '',
    ].join('\n');
    bitbucket = fakeBitbucket({ diff });
    expect((await runMergeCheck(event)).success).toBe(false);
    store.clear();
    bitbucket = fakeBitbucket({ diff, files: { 'src/payments/refund.js': "const opts = (o) => ({ idempotencyKey: 'r-' + o.id });" } });
    expect((await runMergeCheck(event)).success).toBe(true);
  });
});

describe('resolvers', () => {
  it('caches the report per commit and re-scans on demand', async () => {
    bitbucket = fakeBitbucket({ diff: risky });
    const first = (await defined.getReport({ context: prContext, payload: {} })) as { fromCache: boolean; report: { level: string } };
    expect(first.fromCache).toBe(false);
    expect(first.report.level).toBe('high');
    const second = (await defined.getReport({ context: prContext, payload: {} })) as { fromCache: boolean };
    expect(second.fromCache).toBe(true);
    const forced = (await defined.getReport({ context: prContext, payload: { force: true } })) as { fromCache: boolean };
    expect(forced.fromCache).toBe(false);
    // Storage keys never contain the braces Bitbucket wraps UUIDs in.
    expect([...store.keys()].every((k) => !k.includes('{'))).toBe(true);
  });

  it('a new commit invalidates the cached report', async () => {
    bitbucket = fakeBitbucket({ diff: risky, commit: 'aaa' });
    await defined.getReport({ context: prContext, payload: {} });
    bitbucket = fakeBitbucket({ diff: safe, commit: 'bbb' });
    const res = (await defined.getReport({ context: prContext, payload: {} })) as { fromCache: boolean; report: { level: string } };
    expect(res.fromCache).toBe(false);
    expect(res.report.level).toBe('clean');
  });

  it('posts the report as a pull request comment', async () => {
    bitbucket = fakeBitbucket({ diff: risky });
    const res = (await defined.postComment({ context: prContext })) as { url: string };
    expect(res.url).toContain('comment-1');
    const post = calls.find((c) => c.method === 'POST');
    expect(JSON.parse(post!.body!).content.raw).toContain('PayGuard payment-risk report');
  });

  it('ignores IDs sent from the frontend and requires a PR context', async () => {
    await expect(defined.getReport({ context: { workspaceId: WS, extension: {} }, payload: { prId: 1 } })).rejects.toThrow(/opened from a pull request/);
  });

  it('sanitises settings before saving', async () => {
    const ctx = { context: { extension: { repository: { uuid: REPO } } } };
    const saved = (await defined.saveSettings({
      ...ctx,
      payload: { config: { blockOnHigh: 'yes', extraPaymentPaths: [' src/ledger/ ', '', 42], disabledRules: ['PG007', 'NOPE'] } },
    })) as { config: unknown };
    expect(saved.config).toEqual({ blockOnHigh: true, extraPaymentPaths: ['src/ledger/'], disabledRules: ['PG007'] });
    const loaded = (await defined.getSettings(ctx)) as { config: unknown; rules: unknown[] };
    expect(loaded.config).toEqual(saved.config);
    expect(loaded.rules).toHaveLength(11);
  });
});
