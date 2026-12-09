// Checkout flow written with payment failure modes in mind.
const Stripe = require('stripe');
const { getOrder, saveOrder } = require('../orders');

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY, { timeout: 10_000, maxNetworkRetries: 2 });

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function createCheckout(req, res) {
  const order = getOrder(req.body.orderId);
  if (!order) return res.status(404).json({ error: 'order not found' });

  // Amount always comes from our own order record, in paise (integer).
  const amountInPaise = order.amountInPaise;

  let intent;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      intent = await stripe.paymentIntents.create(
        { amount: amountInPaise, currency: 'inr', metadata: { orderId: order.id } },
        { idempotencyKey: `checkout-${order.id}` },
      );
      break;
    } catch (err) {
      const retryable = err.type === 'StripeConnectionError' || err.statusCode === 429;
      console.error('payment intent failed', { orderId: order.id, attempt, type: err.type });
      if (!retryable || attempt === 3) {
        saveOrder({ ...order, status: 'payment_failed' });
        return res.status(502).json({ error: 'payment provider unavailable' });
      }
      await sleep(2 ** attempt * 200 + Math.random() * 100); // exponential backoff with jitter
    }
  }

  saveOrder({ ...order, intentId: intent.id, status: 'pending' });
  res.json({ clientSecret: intent.client_secret });
}

async function notifyFulfilment(orderId) {
  const res = await fetch('https://fulfilment.example.com/payments/notify', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Idempotency-Key': `notify-${orderId}` },
    body: JSON.stringify({ orderId }),
    signal: AbortSignal.timeout(5_000),
  });
  if (!res.ok) throw new Error(`fulfilment notify failed for ${orderId}: ${res.status}`);
}

module.exports = { createCheckout, notifyFulfilment };
