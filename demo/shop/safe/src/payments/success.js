// Page the customer is redirected to after paying. The redirect is only a hint;
// the order is marked paid by the verified webhook.
const Stripe = require('stripe');
const { getOrder } = require('../orders');

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);

async function paymentSuccess(req, res) {
  const order = getOrder(req.query.orderId);
  if (!order) return res.status(404).send('Order not found');

  const intent = await stripe.paymentIntents.retrieve(order.intentId);
  const message = intent.status === 'succeeded' ? 'Thanks, your payment went through!' : 'We are confirming your payment.';
  res.send(message);
}

module.exports = { paymentSuccess };
