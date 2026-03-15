/**
 * quant.js — core quantitative models
 *
 * All prices are in [0,1] representing probability / cents-on-the-dollar.
 */

/**
 * Kelly criterion: fraction of bankroll to wager
 *  f* = (bp - q) / b
 *  where b = net odds (1/price - 1), p = estimated true prob, q = 1 - p
 *
 * Returns fractional Kelly (half-Kelly by default for safety).
 */
function kelly(trueProb, marketPrice, fraction = 0.5) {
  if (marketPrice <= 0 || marketPrice >= 1) return 0;
  const b = 1 / marketPrice - 1; // net odds on YES
  const q = 1 - trueProb;
  const raw = (b * trueProb - q) / b;
  return Math.max(0, raw * fraction); // never negative; apply fraction
}

/**
 * Implied probability from mid-price with vig removal.
 * For a binary market: normalize YES/(YES+NO)
 */
function impliedProbability(yesMid, noMid) {
  const total = yesMid + noMid;
  if (total === 0) return yesMid;
  return yesMid / total; // vig-adjusted
}

/**
 * Estimate fair value using a simple Bayesian prior:
 *   - Base rate from historical resolution data (if available)
 *   - Adjusted by recent volume-weighted price trend
 */
function fairValue(trades) {
  if (!trades || trades.length === 0) return null;
  // VWAP over recent trades
  let totalSize = 0;
  let totalValue = 0;
  for (const t of trades) {
    const size = parseFloat(t.size || 0);
    const price = parseFloat(t.price || 0);
    totalSize += size;
    totalValue += size * price;
  }
  return totalSize > 0 ? totalValue / totalSize : null;
}

/**
 * Edge: percentage advantage over current market price.
 * Positive = favorable bet, negative = avoid.
 */
function edge(trueProb, marketPrice) {
  return trueProb - marketPrice; // in probability points
}

/**
 * Liquidity score: measures depth of order book near mid.
 * Returns USD available within 3 cents of mid on both sides.
 */
function liquidityScore(orderBook, midPrice, spreadCents = 0.03) {
  if (!orderBook) return 0;
  const { bids = [], asks = [] } = orderBook;
  const bidLiq = bids
    .filter(b => midPrice - parseFloat(b.price) <= spreadCents)
    .reduce((s, b) => s + parseFloat(b.size) * parseFloat(b.price), 0);
  const askLiq = asks
    .filter(a => parseFloat(a.price) - midPrice <= spreadCents)
    .reduce((s, a) => s + parseFloat(a.size) * parseFloat(a.price), 0);
  return bidLiq + askLiq;
}

/**
 * Mid price from order book.
 */
function midPrice(orderBook) {
  const { bids = [], asks = [] } = orderBook;
  const bestBid = bids.length > 0 ? parseFloat(bids[0].price) : null;
  const bestAsk = asks.length > 0 ? parseFloat(asks[0].price) : null;
  if (bestBid && bestAsk) return (bestBid + bestAsk) / 2;
  return bestBid || bestAsk || 0;
}

/**
 * Spread in cents (ask - bid).
 */
function spread(orderBook) {
  const { bids = [], asks = [] } = orderBook;
  if (!bids.length || !asks.length) return null;
  return parseFloat(asks[0].price) - parseFloat(bids[0].price);
}

/**
 * Momentum: price change over last N trades (in probability points).
 */
function priceMomentum(trades, n = 10) {
  if (!trades || trades.length < 2) return 0;
  const recent = trades.slice(0, Math.min(n, trades.length));
  const first = parseFloat(recent[recent.length - 1].price);
  const last = parseFloat(recent[0].price);
  return last - first;
}

/**
 * Volume spike: compare latest volume to rolling average.
 */
function volumeSpike(trades, windowSize = 20) {
  if (!trades || trades.length < 2) return 1;
  const recent = trades.slice(0, Math.min(5, trades.length));
  const baseline = trades.slice(0, Math.min(windowSize, trades.length));
  const recentVol = recent.reduce((s, t) => s + parseFloat(t.size || 0), 0) / recent.length;
  const baseVol = baseline.reduce((s, t) => s + parseFloat(t.size || 0), 0) / baseline.length;
  return baseVol > 0 ? recentVol / baseVol : 1;
}

/**
 * Composite signal score (0–100).
 * Weights edge, liquidity, momentum, and volume.
 */
function compositeScore({ edgeVal, liquidityUSD, momentumAbs, volumeSpikeRatio }) {
  const edgeScore = Math.min(100, Math.abs(edgeVal) * 500); // 20% edge → 100
  const liqScore = Math.min(100, liquidityUSD / 100); // $10k liq → 100
  const momScore = Math.min(100, momentumAbs * 400);
  const spikeScore = Math.min(100, (volumeSpikeRatio - 1) * 50);
  return 0.4 * edgeScore + 0.3 * liqScore + 0.2 * momScore + 0.1 * spikeScore;
}

/**
 * Full analysis for a single market outcome.
 */
async function analyzeToken({ tokenId, trueProb, orderBook, trades }) {
  const mid = midPrice(orderBook);
  const sp = spread(orderBook);
  const liq = liquidityScore(orderBook, mid);
  const fv = fairValue(trades) || mid;
  const edgeVal = edge(trueProb || fv, mid);
  const kellyFrac = kelly(trueProb || fv, mid);
  const momentum = priceMomentum(trades);
  const spike = volumeSpike(trades);
  const score = compositeScore({
    edgeVal,
    liquidityUSD: liq,
    momentumAbs: Math.abs(momentum),
    volumeSpikeRatio: spike,
  });

  return {
    tokenId,
    mid,
    spread: sp,
    fairValue: fv,
    edge: edgeVal,
    kelly: kellyFrac,
    liquidity: liq,
    momentum,
    volumeSpike: spike,
    score,
  };
}

module.exports = {
  kelly,
  impliedProbability,
  fairValue,
  edge,
  liquidityScore,
  midPrice,
  spread,
  priceMomentum,
  volumeSpike,
  compositeScore,
  analyzeToken,
};
