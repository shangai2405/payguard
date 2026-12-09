// Stripe webhook handler without signature checks or de-duplication.
const express = require('express');
const { getOrder, saveOrder } = require('../orders');

const router = express.Router();

router.post('/webhooks/stripe', express.json(), (req, res) => {
  const event = req.body;

  if (event.type === 'payment_intent.succeeded') {
    const orderId = event.data.object.metadata.orderId;
    const order = getOrder(orderId);
    saveOrder({ ...order, status: 'paid' });
    // ship the order, send the receipt email, add loyalty points...
  }

  res.sendStatus(200);
});

module.exports = router;
