import assert from 'node:assert/strict';
import { test } from 'node:test';

import { addItem, createCart, getTotal } from '../src/cart.js';
import { getDiscount } from '../src/discounts.js';

test('takes the percentage of a valid code off the total', () => {
  const cart = addItem(createCart(), { id: 'filter', price: 5000 });
  assert.equal(getTotal(cart, ' welcome10 '), 4500);
});

test('gives no discount below the minimum of the code', () => {
  assert.equal(getDiscount('BEANS20', 4999).amount, 0);
});

test('rounds a discount to whole cents', () => {
  assert.equal(getDiscount('WELCOME10', 1455).amount, 146);
});
