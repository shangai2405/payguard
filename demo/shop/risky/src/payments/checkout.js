// Checkout flow written the quick way. PayGuard should flag several problems here.
const Stripe = require('stripe');
const { saveOrder } = require('../orders');

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);

async function createCheckout(req, res) {
  console.log('checkout request', req.body);

  const amount = parseFloat(req.body.amount);
  const amountInPaise = amount * 100;

  let intent;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      intent = await stripe.paymentIntents.create({
        amount: amountInPaise,
        currency: 'inr',
        metadata: { orderId: req.body.orderId },
      });
      break;
    } catch (e) {}
  }

  saveOrder({ id: req.body.orderId, intentId: intent && intent.id, status: 'pending' });
  res.json({ clientSecret: intent && intent.client_secret });
}

async function notifyFulfilment(orderId) {
  await fetch('https://fulfilment.example.com/payments/notify', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ orderId }),
  });
}

module.exports = { createCheckout, notifyFulfilment };
