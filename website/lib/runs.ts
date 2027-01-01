// Real changes from recordings/project, and the text of GLM 5.4 from the recordings in public/demos.
export const runs = [
  {
    name: 'A new feature',
    before: 'What changed',
    diff: `# src/cart.js
+import { getDiscount } from './discounts.js';
+
 /** Prices are in cents. */
 export function createCart() {
…
   return cart.items.reduce((sum, { price, quantity }) => sum + price * quantity, 0);
 }
+
+export function getTotal(cart, code) {
+  const subtotal = getSubtotal(cart);
+  return subtotal - (code ? getDiscount(code, subtotal).amount : 0);
+}

# src/discounts.js (new)
+const CODES = {
+  WELCOME10: { percent: 10 },
+  BEANS20: { percent: 20, minimum: 5000 },
+};
+
+export function getDiscount(code, subtotal) {
+  const discount = CODES[code?.trim().toUpperCase()];
+  if (!discount) return { amount: 0, reason: 'This code does not exist.' };
+  if (subtotal < (discount.minimum ?? 0)) return { amount: 0, reason: 'The cart is below the minimum for this code.' };
+  return { amount: (subtotal * discount.percent) / 100 };
+}`,
    after: 'The commit message it wrote',
    text: `feat(cart): apply discount codes to order totals

- Implemented a discounts module with a code registry (WELCOME10: 10%, BEANS20: 20% with a $50.00 minimum) that validates promo codes against the subtotal and returns the discount amount or a failure reason.
- Added a getTotal(cart, code) function to the cart that applies a valid discount code against the subtotal.
- Normalized code input handling to trim whitespace and ignore case, so codes like ' welcome10 ' are accepted.
- Added unit tests covering valid code application via getTotal() and minimum-spend rejection via getDiscount().`
  },
  {
    name: 'A commit called “fix stuff”',
    before: 'The commit “fix stuff”',
    diff: `# src/discounts.js
   if (!discount) return { amount: 0, reason: 'This code does not exist.' };
   if (subtotal < (discount.minimum ?? 0)) return { amount: 0, reason: 'The cart is below the minimum for this code.' };
-  return { amount: (subtotal * discount.percent) / 100 };
+  return { amount: Math.round((subtotal * discount.percent) / 100) };
 }

# test/discounts.test.js
   assert.equal(getDiscount('BEANS20', 4999).amount, 0);
 });
+
+test('rounds a discount to whole cents', () => {
+  assert.equal(getDiscount('WELCOME10', 1455).amount, 146);
+});`,
    after: 'The message it suggested',
    text: `fix(discounts): round discount amounts to whole cents to prevent fractional cent values

Reason for improvement: The message 'fix stuff' lacks a type, scope, and any description of what was fixed or why. It fails semantic-release parsing and provides zero value in a changelog or git history.`
  },
  {
    name: 'A pull request',
    before: 'What changed',
    diff: `# src/cart.js
 import { getDiscount } from './discounts.js';
+import { getShipping } from './shipping.js';
 
 /** Prices are in cents. */
…
 export function getTotal(cart, code) {
   const subtotal = getSubtotal(cart);
-  return subtotal - (code ? getDiscount(code, subtotal).amount : 0);
+  const discounted = subtotal - (code ? getDiscount(code, subtotal).amount : 0);
+  return discounted + getShipping(discounted);
 }

# src/shipping.js (new)
+const FLAT_RATE = 590;
+const FREE_FROM = 4000;
+
+export function getShipping(subtotal) {
+  return subtotal >= FREE_FROM ? 0 : FLAT_RATE;
+}
+
+/** What is missing for free shipping, for the message in the cart. */
+export function getMissingForFreeShipping(subtotal) {
+  return Math.max(FREE_FROM - subtotal, 0);
+}`,
    after: 'The pull request it opened',
    text: `feat(cart): add flat-rate shipping with free-shipping threshold to totals

Branch: feat/cart-flat-rate-shipping

Summary
Adds shipping cost to cart totals: a flat rate of $5.90, waived when the discounted subtotal reaches $40.00. Also provides a helper to report how much is missing for free shipping, intended for cart messaging.

Review Notes
- Shipping is calculated on the discounted subtotal, not the pre-discount amount. A large coupon can therefore add shipping to a cart that qualified for free shipping before the discount. Confirm this matches business rules.
- No test currently asserts that getTotal includes shipping below the threshold; add one in the cart tests (e.g., a 2000-cent cart returns 2590).`
  }
];
