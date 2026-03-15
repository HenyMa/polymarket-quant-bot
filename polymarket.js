const axios = require('axios');

const BASE = 'https://clob.polymarket.com';
const GAMMA = 'https://gamma-api.polymarket.com';

// Fetch active markets with pagination
async function getMarkets({ limit = 50, offset = 0, active = true } = {}) {
  const res = await axios.get(`${GAMMA}/markets`, {
    params: { limit, offset, active, closed: false },
    timeout: 10000,
  });
  return res.data; // array of market objects
}

// Get order book for a specific token (outcome)
async function getOrderBook(tokenId) {
  const res = await axios.get(`${BASE}/book`, {
    params: { token_id: tokenId },
    timeout: 8000,
  });
  return res.data; // { bids: [{price, size}], asks: [{price, size}] }
}

// Get last traded price for a token
async function getLastPrice(tokenId) {
  const res = await axios.get(`${BASE}/last-trade-price`, {
    params: { token_id: tokenId },
    timeout: 8000,
  });
  return parseFloat(res.data.price);
}

// Get recent trades for a token
async function getTrades(tokenId, limit = 20) {
  const res = await axios.get(`${BASE}/trades`, {
    params: { token_id: tokenId, limit },
    timeout: 8000,
  });
  return res.data.data || [];
}

// Get market by condition_id or slug
async function getMarketBySlug(slug) {
  const res = await axios.get(`${GAMMA}/markets`, {
    params: { slug },
    timeout: 8000,
  });
  const markets = res.data;
  return markets.length > 0 ? markets[0] : null;
}

// Search markets by keyword
async function searchMarkets(query, limit = 10) {
  const res = await axios.get(`${GAMMA}/markets`, {
    params: { limit: 100, active: true, closed: false },
    timeout: 10000,
  });
  const q = query.toLowerCase();
  return (res.data || [])
    .filter(m => m.question && m.question.toLowerCase().includes(q))
    .slice(0, limit);
}

module.exports = { getMarkets, getOrderBook, getLastPrice, getTrades, getMarketBySlug, searchMarkets };
