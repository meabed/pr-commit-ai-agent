import assert from 'node:assert/strict';
import { test } from 'node:test';

import { addItem, createCart, getSubtotal } from '../src/cart.js';

test('adds the quantity of an item that is already in the cart', () => {
  const cart = createCart();
  addItem(cart, { id: 'espresso', price: 1450 });
  addItem(cart, { id: 'espresso', price: 1450, quantity: 2 });
  assert.equal(cart.items.length, 1);
  assert.equal(getSubtotal(cart), 4350);
});
