import { lineIndexAt, type NewSideView } from './diff';
import type { FileDiff, Finding, Severity } from './types';

export interface RuleContext {
  file: FileDiff;
  view: NewSideView;
  /**
   * Text used to look for mitigations (idempotency keys, timeouts, signature
   * checks...). This is the full new version of the file when it could be
   * fetched, otherwise only the code visible in the diff.
   */
  searchText: string;
  isPaymentFile: boolean;
  isTestFile: boolean;
  /** Whether the file creates/captures/refunds money (set before rules run). */
  movesMoney: boolean;
  hasIdempotency: boolean;
}

export interface Rule {
  id: string;
  title: string;
  severity: Severity;
  /** Short description shown on the settings page. */
  summary: string;
  check(ctx: RuleContext): Finding[];
}

interface Hit {
  line: number;
  snippet: string;
}

const MAX_HITS_PER_RULE_PER_FILE = 5;

/**
 * Runs a regex over the visible new-side code and returns matches that touch
 * at least one line added by this pull request.
 */
export function findAdded(view: NewSideView, pattern: RegExp, max = MAX_HITS_PER_RULE_PER_FILE): Hit[] {
  const flags = pattern.flags.includes('g') ? pattern.flags : pattern.flags + 'g';
  const re = new RegExp(pattern.source, flags);
  const hits: Hit[] = [];
  const seen = new Set<number>();
  let m: RegExpExecArray | null;
  while ((m = re.exec(view.text)) !== null) {
    if (m[0].length === 0) {
      re.lastIndex++;
      continue;
    }
    const first = lineIndexAt(view, m.index);
    const last = lineIndexAt(view, m.index + m[0].length - 1);
    let addedIdx = -1;
    for (let i = first; i <= last; i++) {
      if (view.added[i]) {
        addedIdx = i;
        break;
      }
    }
    if (addedIdx === -1) continue;
    const lineNo = view.lineNumbers[first] > 0 ? view.lineNumbers[first] : view.lineNumbers[addedIdx];
    if (seen.has(lineNo)) continue;
    seen.add(lineNo);
    const lineText = view.text.slice(view.lineStarts[first], view.lineStarts[first + 1] !== undefined ? view.lineStarts[first + 1] - 1 : undefined);
    hits.push({ line: lineNo, snippet: lineText.trim().slice(0, 160) });
    if (hits.length >= max) break;
  }
  return hits;
}

function finding(rule: Rule, ctx: RuleContext, hit: Hit, why: string, fix: string, chaosTest: string, severity?: Severity): Finding {
  return {
    ruleId: rule.id,
    title: rule.title,
    severity: severity ?? rule.severity,
    file: ctx.file.path,
    line: hit.line,
    snippet: hit.snippet,
    why,
    fix,
    chaosTest,
  };
}

// --- Shared patterns -------------------------------------------------------

/** Calls that create, capture, refund or pay out money across common gateways. */
export const MONEY_MOVING_CALL = new RegExp(
  [
    // Stripe-style SDKs (Node, Python, Ruby, Go naming)
    String.raw`\b(paymentIntents?|payment_intents?|PaymentIntent|charges?|Charge|refunds?|Refund|payouts?|Payout|transfers?|Transfer)\s*\.\s*(create|capture|confirm|New|Capture|Confirm)\s*\(`,
    // Razorpay / generic "payments.capture", "orders.create", "payments.refund"
    String.raw`\b(payments|orders)\s*\.\s*(create|capture|refund)\s*\(`,
    // REST endpoints that move money
    String.raw`['"\x60][^'"\x60\n]*/v[12]/(charges|payment_intents|refunds|payouts|transfers|checkout/orders|payments/captures|payments/authorizations)[^'"\x60\n]*['"\x60]`,
  ].join('|'),
  'i',
);

const IDEMPOTENCY = /idempoten|Idempotency-Key|PayPal-Request-Id|X-Idempotency|idempotency_key|IdempotencyKey/i;

const WEBHOOK_ROUTE = new RegExp(
  [
    String.raw`\b(app|router|server|api)\s*\.\s*(post|all|use)\s*\(\s*['"\x60][^'"\x60]*webhook`,
    String.raw`@\w*\.?(route|post|Post|PostMapping|RequestMapping)\s*\(\s*(path\s*=\s*)?['"][^'"]*webhook`,
    String.raw`HandleFunc\s*\(\s*"[^"]*webhook`,
    String.raw`\b(export\s+)?(async\s+)?function\s+\w*[wW]ebhook\w*\s*\(`,
    String.raw`\bconst\s+\w*[wW]ebhook\w*\s*=\s*(async\s*)?\(`,
    String.raw`\bdef\s+\w*webhook\w*\s*\(`,
    String.raw`\bfunc\s+(\(\w+\s+\*?\w+\)\s*)?\w*[wW]ebhook\w*\s*\(`,
  ].join('|'),
  'i',
);

const SIGNATURE_CHECK =
  /constructEvent|verifyWebhook|validateWebhookSignature|verify_?webhook|webhooks\s*\.\s*verify|createHmac|hmac\s*\.\s*new|hmac\.New|HmacSHA256|timingSafeEqual|compare_digest|hmac\.Equal|Stripe-Signature|X-Razorpay-Signature|PAYPAL-TRANSMISSION-SIG|verify-webhook-signature|verifySignature|verify_signature|signature\s*\)\s*;?\s*$/im;

const EVENT_DEDUP =
  /event\.id\b|event_id|eventId|\bdedup|idempoten|processed_?events?|alreadyProcessed|already_processed|isProcessed|ON CONFLICT|INSERT OR IGNORE|upsert|\bsetnx\b|SETNX|SetNX|\.exists\s*\(/i;

const OUTBOUND_HTTP =
  /\b(fetch|axios(\s*\.\s*(get|post|put|patch|request))?|got(\s*\.\s*(get|post))?|superagent\s*\.\s*(get|post)|requests\s*\.\s*(get|post|put|patch|request)|httpx\s*\.\s*(get|post|put)|http\s*\.\s*(Post|Get|NewRequest)|(client|Client|httpClient)\s*\.\s*(Do|Post|Get|send|execute|exchange))\s*\(/;

const TIMEOUT = /timeout|Timeout|AbortController|AbortSignal|\bsignal\s*:|WithTimeout|WithDeadline|deadline|Deadline|connectTimeout|readTimeout|requestTimeout/;

const RETRY_LOOP =
  /\b(for|while)\b[^\n{]*(attempt|retr(y|ies)|tries|maxAttempts|maxRetries|MAX_RETRIES)[^\n]*|\b(attempt|retr(y|ies)|tries)\w*\s*(<|<=|\+\+|\+=|-=)/i;

const BACKOFF =
  /backoff|Backoff|sleep\s*\(|time\.Sleep|setTimeout|delay\s*\(|\bdelay\b|jitter|exponential|Retry-After|retry-after|p-retry|async-retry|tenacity|retrying|resilience4j|@Retryable/;

// --- Rules -----------------------------------------------------------------

export const RULES: Rule[] = [
  {
    id: 'PG001',
    title: 'Live payment secret committed',
    severity: 'high',
    summary: 'Live Stripe/Razorpay keys or webhook signing secrets written into code.',
    check(ctx) {
      const hits = findAdded(ctx.view, /\b(sk_live_[0-9A-Za-z]{8,}|rk_live_[0-9A-Za-z]{8,}|rzp_live_[0-9A-Za-z]{6,}|whsec_[0-9A-Za-z]{16,})/);
      return hits.map((h) =>
        finding(
          this,
          ctx,
          { ...h, snippet: h.snippet.replace(/(sk_live_|rk_live_|rzp_live_|whsec_)[0-9A-Za-z]+/g, '$1••••••') },
          'Anyone with read access to this repository (or its history) can now move money or forge webhook events.',
          'Remove it, rotate the key in the gateway dashboard now, and load it from an environment variable or secret manager.',
          'Rotate the key in a sandbox and confirm the service still starts and fails closed when the secret is missing.',
        ),
      );
    },
  },
  {
    id: 'PG002',
    title: 'Payment call without an idempotency key',
    severity: 'high',
    summary: 'Charge/refund/payout calls that could be executed twice on a retry or double-click.',
    check(ctx) {
      if (!ctx.isPaymentFile || ctx.hasIdempotency) return [];
      return findAdded(ctx.view, MONEY_MOVING_CALL).map((h) =>
        finding(
          this,
          ctx,
          h,
          'If this request times out and is retried (by your code, a queue, or a user double-clicking), the customer can be charged or refunded twice.',
          'Send a stable idempotency key per business operation (e.g. order id + attempt type) using the gateway\'s Idempotency-Key / PayPal-Request-Id header or SDK option.',
          'Fire the same request twice in parallel and once after a forced timeout; confirm exactly one charge exists at the gateway.',
        ),
      );
    },
  },
  {
    id: 'PG003',
    title: 'Webhook handler without signature verification',
    severity: 'high',
    summary: 'Webhook endpoints that accept events without verifying the gateway signature.',
    check(ctx) {
      if (!ctx.isPaymentFile || SIGNATURE_CHECK.test(ctx.searchText)) return [];
      return findAdded(ctx.view, WEBHOOK_ROUTE, 1).map((h) =>
        finding(
          this,
          ctx,
          h,
          'Anyone who finds this URL can post a fake "payment succeeded" event and get an order marked as paid.',
          'Verify the signature header with the gateway SDK (e.g. stripe.webhooks.constructEvent, Razorpay validateWebhookSignature) using the raw request body before trusting the event.',
          'Send the endpoint an event with a missing and a tampered signature; both must be rejected with a 4xx and change nothing.',
        ),
      );
    },
  },
  {
    id: 'PG004',
    title: 'Webhook events not de-duplicated',
    severity: 'medium',
    summary: 'Webhook handlers with no check for events that were already processed.',
    check(ctx) {
      if (!ctx.isPaymentFile || EVENT_DEDUP.test(ctx.searchText)) return [];
      return findAdded(ctx.view, WEBHOOK_ROUTE, 1).map((h) =>
        finding(
          this,
          ctx,
          h,
          'Gateways deliver webhooks at least once, so the same event can arrive several times and trigger duplicate fulfilment, emails or credits.',
          'Store each processed event id (unique constraint or SETNX) and return 200 early when an id has already been handled.',
          'Replay the same webhook event three times; fulfilment, emails and ledger entries must happen once.',
        ),
      );
    },
  },
  {
    id: 'PG005',
    title: 'Outbound payment request without a timeout',
    severity: 'medium',
    summary: 'HTTP calls in payment code with no timeout or abort signal.',
    check(ctx) {
      if (!ctx.isPaymentFile || TIMEOUT.test(ctx.searchText)) return [];
      return findAdded(ctx.view, OUTBOUND_HTTP, 3).map((h) =>
        finding(
          this,
          ctx,
          h,
          'A slow gateway can hang this request and tie up workers; if the caller gives up and retries, the original may still succeed in the background.',
          'Set an explicit timeout (AbortController, client timeout, context.WithTimeout) and treat a timeout as "unknown outcome": reconcile with the gateway before retrying.',
          'Make the gateway respond after 30s (or never) in a test environment and check the request is aborted and the payment is reconciled, not blindly retried.',
        ),
      );
    },
  },
  {
    id: 'PG006',
    title: 'Retry loop without backoff',
    severity: 'medium',
    summary: 'Retries with no delay; escalates to high when the retried call moves money without an idempotency key.',
    check(ctx) {
      if (!ctx.isPaymentFile || BACKOFF.test(ctx.searchText)) return [];
      const unsafe = ctx.movesMoney && !ctx.hasIdempotency;
      return findAdded(ctx.view, RETRY_LOOP, 1).map((h) =>
        finding(
          this,
          ctx,
          h,
          unsafe
            ? 'This loop retries straight away and the code moves money without an idempotency key, so a retry after a timeout can charge the customer twice.'
            : 'Retrying immediately hammers a gateway that is already struggling and can trip its rate limits.',
          'Use exponential backoff with jitter, cap the attempts, honour Retry-After, and only retry errors that are safe to retry.',
          'Return 429/503 from the gateway five times in a row and confirm the delays grow, the attempts stop at the cap and no duplicate charge appears.',
          unsafe ? 'high' : undefined,
        ),
      );
    },
  },
  {
    id: 'PG007',
    title: 'Money handled as a floating-point number',
    severity: 'medium',
    summary: 'parseFloat/float on amounts, or "* 100" conversions without rounding.',
    check(ctx) {
      if (!ctx.isPaymentFile) return [];
      const pattern =
        /parseFloat\s*\([^)\n]*(amount|price|total|balance|fare|cost)|\b(float|double|float64|Float64|float32)\b[^;\n]{0,40}\b(amount|price|total|balance)|\b(float|Float)\s*\(\s*[^)\n]*(amount|price|total)|\b\w*(amount|price|total)\w*\s*\*\s*100\b(?![^\n]*(Math\.round|round\s*\(|Math\.trunc|toFixed|Decimal|BigDecimal))/i;
      return findAdded(ctx.view, pattern, 3).map((h) =>
        finding(
          this,
          ctx,
          h,
          'Floating-point maths cannot represent most decimal amounts exactly (19.99 * 100 = 1998.9999999999998), so customers get charged or refunded the wrong number of paise/cents.',
          'Keep amounts as integers in the smallest unit, or use a decimal type (Decimal, BigDecimal, decimal.js) and round explicitly.',
          'Run the conversion over amounts like 19.99, 0.1 + 0.2 and 1.005 and check the minor-unit value is exact.',
        ),
      );
    },
  },
  {
    id: 'PG008',
    title: 'Payment error silently swallowed',
    severity: 'medium',
    summary: 'Empty catch / except: pass / ignored err in payment code.',
    check(ctx) {
      if (!ctx.isPaymentFile) return [];
      const pattern =
        /catch\s*(\([^)]*\))?\s*\{\s*\}|catch\s*(\([^)]*\))?\s*\{\s*(\/\/[^\n]*)?\n\s*\}|except(\s+[\w.]+(\s+as\s+\w+)?)?\s*:\s*\n?\s*pass\b|if\s+err\s*!=\s*nil\s*\{\s*\}|\b_\s*=\s*err\b|\.catch\s*\(\s*\(\s*\w*\s*\)\s*=>\s*(\{\s*\}|null|undefined)\s*\)/;
      return findAdded(ctx.view, pattern, 3).map((h) =>
        finding(
          this,
          ctx,
          h,
          'If the gateway call fails here nobody finds out: the order can be left half-paid or marked paid when it is not.',
          'Handle the failure explicitly: log it with the payment/order id, surface an error or mark the payment as failed/pending, and alert.',
          'Force the gateway to return 500 for this call and confirm the order ends up in a visible failed/pending state with an alert or log entry.',
        ),
      );
    },
  },
  {
    id: 'PG009',
    title: 'Sensitive payment data written to logs',
    severity: 'medium',
    summary: 'Logging card numbers, CVV or whole payment request bodies.',
    check(ctx) {
      if (!ctx.isPaymentFile) return [];
      const pattern =
        /(console\s*\.\s*(log|info|debug|warn|error)|\blog(ger)?\s*\.\s*\w+|\bprint(ln|f)?\s*\(|System\.out\.print\w*|fmt\.Print\w*)\s*\(?[^\n]*(card_?number|cardNumber|card\.number|\bcvv\b|\bcvc\b|\bpan\b|req\.body\b|request\.body\b|request\.data\b|request\.json\b)/i;
      return findAdded(ctx.view, pattern, 3).map((h) =>
        finding(
          this,
          ctx,
          h,
          'Card data or full payment payloads in logs end up in log storage, dashboards and third-party tools, which breaks PCI DSS rules and leaks customer data.',
          'Log only ids (order id, payment id, last 4 digits) and use a redaction helper for request bodies.',
          'Run a test payment with a test card and search the logs for the full card number, CVV and raw body; none should appear.',
        ),
      );
    },
  },
  {
    id: 'PG010',
    title: 'Payment status trusted from the client',
    severity: 'high',
    summary: 'Marking payments successful based on query/body values sent by the browser.',
    check(ctx) {
      if (!ctx.isPaymentFile) return [];
      const pattern =
        /\b(req|request|ctx\.request|c)\s*\.\s*(query|body|params|args|form|GET|POST|Query|PostForm|FormValue)\s*(\.|\[|\()\s*['"]?(status|payment_status|paymentStatus|success|paid|is_paid|isPaid|payment_success)\b/i;
      return findAdded(ctx.view, pattern, 3).map((h) =>
        finding(
          this,
          ctx,
          h,
          'The browser controls this value, so a user can edit the redirect URL to "status=success" and get the order marked paid without paying.',
          'Treat the redirect only as a hint: confirm the payment with the gateway API or a verified webhook before fulfilling the order.',
          'Open the success redirect URL by hand with status=success for an order that was never paid; the order must stay unpaid.',
        ),
      );
    },
  },
  {
    id: 'PG011',
    title: 'Charge amount taken from the request',
    severity: 'medium',
    summary: 'Amounts read from the request body/query instead of the server-side order.',
    check(ctx) {
      if (!ctx.isPaymentFile) return [];
      const pattern =
        /\b(req|request|ctx\.request|c)\s*\.\s*(query|body|params|args|form|GET|POST|Query|PostForm|FormValue)\s*(\.|\[|\()\s*['"]?(amount|price|total|amount_paid|amountPaid)\b/i;
      return findAdded(ctx.view, pattern, 3).map((h) =>
        finding(
          this,
          ctx,
          h,
          'If the amount comes from the client, a user can change it and pay ₹1 for a ₹1,000 order.',
          'Look up the amount from the server-side order/cart by id and ignore any amount the client sends.',
          'Submit the checkout request with the amount changed to 1 and confirm the gateway is still charged the real order total.',
        ),
      );
    },
  },
];

export const RULE_IDS = RULES.map((r) => r.id);

export function ruleSummaries(): { id: string; title: string; severity: Severity; summary: string }[] {
  return RULES.map(({ id, title, severity, summary }) => ({ id, title, severity, summary }));
}

export const PATTERNS = { MONEY_MOVING_CALL, IDEMPOTENCY };
