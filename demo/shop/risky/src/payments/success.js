// Page the customer is redirected to after paying.
const { getOrder, saveOrder } = require('../orders');

function paymentSuccess(req, res) {
  const order = getOrder(req.query.orderId);
  if (req.query.status === 'success') {
    saveOrder({ ...order, status: 'paid' });
  }
  res.send('Thanks for your order!');
}

module.exports = { paymentSuccess };
