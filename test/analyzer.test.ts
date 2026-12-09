import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { analyzeDiff, candidatePaymentFiles } from '../src/analyzer/analyze';
import { parseUnifiedDiff } from '../src/analyzer/diff';
import { mergeCheckMessage, reportToMarkdown } from '../src/analyzer/format';
import { RULE_IDS } from '../src/analyzer/rules';

const fixture = (name: string) => readFileSync(join(__dirname, 'fixtures', name), 'utf8');

/** Builds a one-file diff that adds `code` as a new file at `path`. */
function newFileDiff(path: string, code: string): string {
  const lines = code.replace(/\n$/, '').split('\n');
  return [
    `diff --git a/${path} b/${path}`,
    'new file mode 100644',
    'index 0000000..1111111',
    '--- /dev/null',
    `+++ b/${path}`,
    `@@ -0,0 +1,${lines.length} @@`,
    ...lines.map((l) => `+${l}`),
    '',
  ].join('\n');
}

const ids = (diff: string, opts = {}) => analyzeDiff(diff, opts).findings.map((f) => f.ruleId).sort();

describe('diff parser', () => {
  it('tracks new-side line numbers across hunks and ignores deleted lines', () => {
    const diff = [
      'diff --git a/src/pay.js b/src/pay.js',
      'index 1..2 100644',
      '--- a/src/pay.js',
      '+++ b/src/pay.js',
      '@@ -1,3 +1,3 @@',
      ' const a = 1;',
      '-const b = 2;',
      '+const b = 3;',
      ' const c = 4;',
      '@@ -10,2 +10,3 @@',
      ' x();',
      '+y();',
      ' z();',
      '',
    ].join('\n');
    const [file] = parseUnifiedDiff(diff);
    expect(file.path).toBe('src/pay.js');
    expect(file.status).toBe('modified');
    const added = file.hunks.flatMap((h) => h.lines).filter((l) => l.type === 'add');
    expect(added.map((l) => [l.content, l.newLine])).toEqual([
      ['const b = 3;', 2],
      ['y();', 11],
    ]);
  });

  it('detects new, deleted, renamed and binary files', () => {
    const diff = [
      'diff --git a/a.js b/a.js',
      'new file mode 100644',
      '--- /dev/null',
      '+++ b/a.js',
      '@@ -0,0 +1 @@',
      '+x',
      'diff --git a/b.js b/b.js',
      'deleted file mode 100644',
      '--- a/b.js',
      '+++ /dev/null',
      '@@ -1 +0,0 @@',
      '-y',
      'diff --git a/old.js b/new.js',
      'similarity index 100%',
      'rename from old.js',
      'rename to new.js',
      'diff --git a/logo.png b/logo.png',
      'Binary files a/logo.png and b/logo.png differ',
      '',
    ].join('\n');
    const files = parseUnifiedDiff(diff);
    expect(files.map((f) => [f.path, f.status, f.binary])).toEqual([
      ['a.js', 'added', false],
      ['b.js', 'deleted', false],
      ['new.js', 'renamed', false],
      ['logo.png', 'modified', true],
    ]);
  });
});

describe('demo pull requests', () => {
  it('flags the quick checkout branch with the expected risks and line numbers', () => {
    const report = analyzeDiff(fixture('risky.diff'));
    expect(report.level).toBe('high');
    expect(report.paymentFiles).toEqual(['src/payments/checkout.js', 'src/payments/success.js', 'src/payments/webhook.js']);
    const where = report.findings.map((f) => `${f.ruleId}@${f.file}:${f.line}`);
    expect(where).toEqual(
      expect.arrayContaining([
        'PG002@src/payments/checkout.js:16',
        'PG003@src/payments/webhook.js:7',
        'PG004@src/payments/webhook.js:7',
        'PG005@src/payments/checkout.js:30',
        'PG007@src/payments/checkout.js:10',
        'PG007@src/payments/checkout.js:11',
        'PG008@src/payments/checkout.js:22',
        'PG009@src/payments/checkout.js:8',
        'PG010@src/payments/success.js:6',
        'PG011@src/payments/checkout.js:10',
      ]),
    );
    // The retry loop wraps a charge with no idempotency key, so it is escalated.
    const retry = report.findings.find((f) => f.ruleId === 'PG006');
    expect(retry?.severity).toBe('high');
    // High findings come first.
    expect(report.findings[0].severity).toBe('high');
  });

  it('passes the hardened checkout branch with no findings', () => {
    const report = analyzeDiff(fixture('safe.diff'));
    expect(report.paymentFiles).toHaveLength(3);
    expect(report.findings).toEqual([]);
    expect(report.level).toBe('clean');
    expect(report.score).toBe(0);
  });
});

describe('rules', () => {
  it('PG001 catches live keys anywhere and masks them in the snippet', () => {
    const key = 'sk_' + 'live_' + 'a1B2c3D4e5F6g7H8';
    const report = analyzeDiff(newFileDiff('config/settings.js', `module.exports = { stripeKey: '${key}' };`));
    expect(report.findings.map((f) => f.ruleId)).toEqual(['PG001']);
    expect(report.findings[0].snippet).not.toContain('a1B2c3D4');
    expect(report.findings[0].snippet).toContain('sk_live_••••••');
  });

  it('PG002 is silenced when the full file sends an idempotency key outside the diff', () => {
    const diff = [
      'diff --git a/src/billing/refund.js b/src/billing/refund.js',
      '--- a/src/billing/refund.js',
      '+++ b/src/billing/refund.js',
      '@@ -20,2 +20,3 @@',
      ' async function refund(order) {',
      '+  return stripe.refunds.create({ payment_intent: order.pi }, opts(order));',
      ' }',
      '',
    ].join('\n');
    expect(ids(diff)).toContain('PG002');
    const fullText = "const opts = (o) => ({ idempotencyKey: 'refund-' + o.id });\nasync function refund(order) {\n  return stripe.refunds.create({ payment_intent: order.pi }, opts(order));\n}";
    expect(ids(diff, { fullTexts: { 'src/billing/refund.js': fullText } })).not.toContain('PG002');
  });

  it('works on Python: webhook without verification and except: pass', () => {
    const code = [
      'import razorpay',
      '',
      '@app.post("/razorpay/webhook")',
      'def razorpay_webhook():',
      '    payload = request.json',
      '    try:',
      '        mark_paid(payload["payload"]["payment"]["entity"]["order_id"])',
      '    except Exception:',
      '        pass',
      '    return "", 200',
    ].join('\n');
    const found = ids(newFileDiff('app/payments.py', code));
    expect(found).toEqual(expect.arrayContaining(['PG003', 'PG004', 'PG008']));
  });

  it('works on Go: http call without timeout and ignored error', () => {
    const code = [
      'package payments',
      '',
      'func CapturePayment(id string) {',
      '\tresp, err := http.Post("https://api.razorpay.com/v1/payments/"+id+"/capture", "application/json", nil)',
      '\t_ = err',
      '\tdefer resp.Body.Close()',
      '}',
    ].join('\n');
    const found = ids(newFileDiff('internal/payments/capture.go', code));
    expect(found).toEqual(expect.arrayContaining(['PG005', 'PG008']));
  });

  it('ignores non-payment code even if it has the same patterns', () => {
    const code = ['async function loadProfile() {', '  try { await fetch("/api/me"); } catch (e) {}', '}'].join('\n');
    expect(ids(newFileDiff('src/profile/view.js', code))).toEqual([]);
  });

  it('skips test files except for live secrets', () => {
    const code = ["it('charges', async () => {", '  await stripe.paymentIntents.create({ amount: 100 });', '});'].join('\n');
    expect(ids(newFileDiff('src/payments/__tests__/checkout.test.js', code))).toEqual([]);
  });

  it('only reports problems on lines the pull request added', () => {
    const diff = [
      'diff --git a/src/payments/charge.js b/src/payments/charge.js',
      '--- a/src/payments/charge.js',
      '+++ b/src/payments/charge.js',
      '@@ -1,3 +1,4 @@',
      ' const amount = parseFloat(input.amount);',
      ' const charge = await stripe.charges.create({ amount });',
      '+// tidy up comment only',
      ' module.exports = charge;',
      '',
    ].join('\n');
    expect(ids(diff)).toEqual([]);
  });
});

describe('configuration', () => {
  it('can switch individual rules off', () => {
    const all = ids(fixture('risky.diff'));
    const without = ids(fixture('risky.diff'), { config: { blockOnHigh: true, extraPaymentPaths: [], disabledRules: ['PG007', 'PG009'] } });
    expect(all).toContain('PG007');
    expect(without).not.toContain('PG007');
    expect(without).not.toContain('PG009');
  });

  it('treats extra configured paths as payment code', () => {
    const code = ['async function settle() {', '  try { await fetch("https://bank.example/settle"); } catch (e) {}', '}'].join('\n');
    expect(ids(newFileDiff('src/core/settle.js', code))).toEqual([]);
    const found = ids(newFileDiff('src/core/settle.js', code), { config: { blockOnHigh: true, extraPaymentPaths: ['src/core/'], disabledRules: [] } });
    expect(found).toEqual(expect.arrayContaining(['PG005', 'PG008']));
  });

  it('lists candidate payment files for full-text fetching', () => {
    expect(candidatePaymentFiles(fixture('risky.diff'))).toEqual(['src/payments/checkout.js', 'src/payments/success.js', 'src/payments/webhook.js']);
  });

  it('exposes eleven rules with unique ids', () => {
    expect(new Set(RULE_IDS).size).toBe(RULE_IDS.length);
    expect(RULE_IDS).toHaveLength(11);
  });
});

describe('formatting', () => {
  it('summarises the merge check result in one line', () => {
    const risky = analyzeDiff(fixture('risky.diff'));
    expect(mergeCheckMessage(risky, true)).toMatch(/^PayGuard blocked this merge: 4 high, 7 medium risks in payment code\. Top: /);
    expect(mergeCheckMessage(analyzeDiff(fixture('safe.diff')), false)).toBe('PayGuard: 3 payment files checked, no risks found.');
    expect(mergeCheckMessage(analyzeDiff(newFileDiff('README.txt', 'hi')), false)).toBe('PayGuard: no payment-related changes in this pull request.');
  });

  it('renders a markdown comment with fixes and chaos tests', () => {
    const md = reportToMarkdown(analyzeDiff(fixture('risky.diff')));
    expect(md).toContain('PayGuard payment-risk report');
    expect(md).toContain('*Test before merging:*');
    expect(md).toContain('`src/payments/checkout.js:16`');
  });
});
