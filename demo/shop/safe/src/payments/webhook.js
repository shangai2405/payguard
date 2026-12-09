// Stripe webhook handler that verifies signatures and ignores repeated events.
const express = require('express');
const Stripe = require('stripe');
const { getOrder, saveOrder } = require('../orders');

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);
const router = express.Router();
const processedEventIds = new Set(); // use a DB table with a unique key in production

router.post('/webhooks/stripe', express.raw({ type: 'application/json' }), (req, res) => {
  let event;
  try {
    event = stripe.webhooks.constructEvent(req.body, req.headers['stripe-signature'], process.env.STRIPE_WEBHOOK_SECRET);
  } catch (err) {
    console.warn('rejected webhook with bad signature');
    return res.sendStatus(400);
  }

  if (processedEventIds.has(event.id)) return res.sendStatus(200);
  processedEventIds.add(event.id);

  if (event.type === 'payment_intent.succeeded') {
    const orderId = event.data.object.metadata.orderId;
    const order = getOrder(orderId);
    if (order && order.status !== 'paid') saveOrder({ ...order, status: 'paid' });
  }

  res.sendStatus(200);
});

module.exports = router;
