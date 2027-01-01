const CODES = {
  WELCOME10: { percent: 10 },
  BEANS20: { percent: 20, minimum: 5000 },
};

export function getDiscount(code, subtotal) {
  const discount = CODES[code?.trim().toUpperCase()];
  if (!discount) return { amount: 0, reason: 'This code does not exist.' };
  if (subtotal < (discount.minimum ?? 0)) return { amount: 0, reason: 'The cart is below the minimum for this code.' };
  return { amount: Math.round((subtotal * discount.percent) / 100) };
}
