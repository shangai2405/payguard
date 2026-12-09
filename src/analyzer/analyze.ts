import { addedLines, newSideView, parseUnifiedDiff } from './diff';
import { PATTERNS, RULES, type RuleContext } from './rules';
import type { FileDiff, Finding, PayGuardConfig, Report, RiskLevel, Severity } from './types';
import { DEFAULT_CONFIG } from './types';

const PAYMENT_PATH =
  /(pay|payment|checkout|billing|invoice|refund|charge|webhook|stripe|razorpay|paypal|braintree|adyen|cashfree|paytm|phonepe|upi|wallet|payout|subscription|ledger|transaction)/i;

const PAYMENT_CONTENT =
  /\b(stripe|razorpay|paypal|braintree|adyen|cashfree|paymentIntent|payment_intent|PaymentIntent|checkout|refund|payout|idempoten|webhook|capture|chargeback|amount_(due|paid)|currency)\b/i;

const TEST_PATH = /(^|\/)(test|tests|__tests__|__mocks__|spec|specs|fixtures?|testdata)\/|\.(test|spec)\.[a-z]+$|_test\.(go|py)$|(^|\/)test_[^/]+\.py$/i;

const SKIP_PATH =
  /(^|\/)(node_modules|vendor|dist|build|\.git)\/|(package-lock\.json|yarn\.lock|pnpm-lock\.yaml|go\.sum|Cargo\.lock|poetry\.lock)$|\.(min\.js|map|png|jpe?g|gif|svg|ico|pdf|lock|md|txt|csv)$/i;

export const MAX_FILES = 200;
export const MAX_ADDED_LINES_PER_FILE = 3000;

export function isTestPath(path: string): boolean {
  return TEST_PATH.test(path);
}

export function shouldSkip(file: FileDiff): boolean {
  return file.status === 'deleted' || file.binary || SKIP_PATH.test(file.path);
}

export function isPaymentFile(file: FileDiff, config: PayGuardConfig, fullText?: string): boolean {
  const lowerPath = file.path.toLowerCase();
  if (config.extraPaymentPaths.some((p) => p.trim() && lowerPath.includes(p.trim().toLowerCase()))) return true;
  if (PAYMENT_PATH.test(file.path)) return true;
  const text = fullText ?? addedLines(file).map((l) => l.content).join('\n');
  return PAYMENT_CONTENT.test(text);
}

/** Files whose full contents are worth fetching to reduce false positives. */
export function candidatePaymentFiles(diff: string, config: PayGuardConfig = DEFAULT_CONFIG): string[] {
  return parseUnifiedDiff(diff)
    .filter((f) => !shouldSkip(f) && !isTestPath(f.path) && isPaymentFile(f, config))
    .map((f) => f.path);
}

const WEIGHT: Record<Severity, number> = { high: 30, medium: 12, low: 4 };
const ORDER: Record<Severity, number> = { high: 0, medium: 1, low: 2 };

export function levelFor(counts: Record<Severity, number>): RiskLevel {
  if (counts.high > 0) return 'high';
  if (counts.medium > 0) return 'medium';
  if (counts.low > 0) return 'low';
  return 'clean';
}

export interface AnalyzeOptions {
  config?: PayGuardConfig;
  /** Full new-version text of files, keyed by path, used for mitigation checks. */
  fullTexts?: Record<string, string>;
  /** Mark the report as truncated (e.g. the diff was cut short when fetched). */
  truncated?: boolean;
  now?: Date;
}

export function analyzeDiff(diff: string, options: AnalyzeOptions = {}): Report {
  const config = { ...DEFAULT_CONFIG, ...(options.config ?? {}) };
  const fullTexts = options.fullTexts ?? {};
  const disabled = new Set(config.disabledRules);
  const activeRules = RULES.filter((r) => !disabled.has(r.id));

  let files = parseUnifiedDiff(diff).filter((f) => !shouldSkip(f));
  let truncated = options.truncated ?? false;
  if (files.length > MAX_FILES) {
    files = files.slice(0, MAX_FILES);
    truncated = true;
  }

  const findings: Finding[] = [];
  const paymentFiles: string[] = [];

  for (const file of files) {
    if (addedLines(file).length > MAX_ADDED_LINES_PER_FILE) truncated = true;
    const fullText = fullTexts[file.path];
    const view = newSideView(file);
    const searchText = fullText ?? view.text;
    const testFile = isTestPath(file.path);
    const payment = !testFile && isPaymentFile(file, config, fullText);
    if (payment) paymentFiles.push(file.path);

    const ctx: RuleContext = {
      file,
      view,
      searchText,
      isPaymentFile: payment,
      isTestFile: testFile,
      movesMoney: new RegExp(PATTERNS.MONEY_MOVING_CALL.source, 'i').test(searchText),
      hasIdempotency: PATTERNS.IDEMPOTENCY.test(searchText),
    };

    for (const rule of activeRules) {
      try {
        findings.push(...rule.check(ctx));
      } catch (err) {
        // A broken rule must never take down the whole check.
        console.error(`PayGuard rule ${rule.id} failed on ${file.path}`, err);
      }
    }
  }

  findings.sort((a, b) => ORDER[a.severity] - ORDER[b.severity] || a.file.localeCompare(b.file) || (a.line ?? 0) - (b.line ?? 0));

  const counts: Record<Severity, number> = { high: 0, medium: 0, low: 0 };
  for (const f of findings) counts[f.severity]++;

  return {
    filesScanned: files.length,
    paymentFiles,
    findings,
    counts,
    score: Math.min(100, counts.high * WEIGHT.high + counts.medium * WEIGHT.medium + counts.low * WEIGHT.low),
    level: levelFor(counts),
    truncated,
    generatedAt: (options.now ?? new Date()).toISOString(),
  };
}
