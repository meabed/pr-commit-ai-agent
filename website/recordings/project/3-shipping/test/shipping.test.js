import assert from 'node:assert/strict';
import { test } from 'node:test';

import { getMissingForFreeShipping, getShipping } from '../src/shipping.js';

test('ships for free from 40.00', () => {
  assert.equal(getShipping(3999), 590);
  assert.equal(getShipping(4000), 0);
  assert.equal(getMissingForFreeShipping(3500), 500);
});
