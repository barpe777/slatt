'use strict';

// Highest unit price a till accepts. The original ceiling (1,000,000) was
// sized for rupees; in Argentine pesos an ordinary product such as a bicycle
// already costs more than that. The ceiling still exists to stop an obvious
// typo (an extra zero or two), not to cap real prices.
const MAX_UNIT_PRICE = 1000000000;

module.exports = { MAX_UNIT_PRICE };
