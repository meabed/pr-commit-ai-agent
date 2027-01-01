const FLAT_RATE = 590;
const FREE_FROM = 4000;

export function getShipping(subtotal) {
  return subtotal >= FREE_FROM ? 0 : FLAT_RATE;
}

/** What is missing for free shipping, for the message in the cart. */
export function getMissingForFreeShipping(subtotal) {
  return Math.max(FREE_FROM - subtotal, 0);
}
