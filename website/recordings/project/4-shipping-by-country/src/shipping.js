const RATES = {
  DE: { flat: 590, freeFrom: 4000 },
  AT: { flat: 890, freeFrom: 6000 },
  CH: { flat: 1490, freeFrom: 10000 },
};

function getRate(country) {
  const rate = RATES[country];
  if (!rate) throw new Error(`We do not ship to ${country} yet.`);
  return rate;
}

export function getShipping(subtotal, country = 'DE') {
  const { flat, freeFrom } = getRate(country);
  return subtotal >= freeFrom ? 0 : flat;
}

/** What is missing for free shipping, for the message in the cart. */
export function getMissingForFreeShipping(subtotal, country = 'DE') {
  return Math.max(getRate(country).freeFrom - subtotal, 0);
}
