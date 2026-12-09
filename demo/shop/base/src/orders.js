// In-memory order store for the demo shop.
const orders = new Map();

function getOrder(id) {
  return orders.get(id);
}

function saveOrder(order) {
  orders.set(order.id, order);
  return order;
}

module.exports = { getOrder, saveOrder };
