import { getDiscount } from './discounts.js';
import { getShipping } from './shipping.js';

/** Prices are in cents. */
export function createCart() {
  return { items: [] };
}

export function addItem(cart, item) {
  const existing = cart.items.find(({ id }) => id === item.id);
  if (existing) {
    existing.quantity += item.quantity ?? 1;
  } else {
    cart.items.push({ ...item, quantity: item.quantity ?? 1 });
  }
  return cart;
}

export function getSubtotal(cart) {
  return cart.items.reduce((sum, { price, quantity }) => sum + price * quantity, 0);
}

export function getTotal(cart, code) {
  const subtotal = getSubtotal(cart);
  const discounted = subtotal - (code ? getDiscount(code, subtotal).amount : 0);
  return discounted + getShipping(discounted);
}
