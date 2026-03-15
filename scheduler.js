const cron = require('node-cron');
const { EmbedBuilder } = require('discord.js');
const polymarket = require('./polymarket');
const quant = require('./quant');

// Track recently alerted markets to avoid spam (condition_id → timestamp)
const recentAlerts = new Map();
const ALERT_COOLDOWN_MS = 4 * 60 * 60 * 1000; // 4 hours

function start(client) {
  const alertChannel = process.env.ALERT_CHANNEL_ID;
  const digestChannel = process.env.DIGEST_CHANNEL_ID;

  if (!alertChannel) {
    console.warn('[scheduler] ALERT_CHANNEL_ID not set — alerts disabled');
    return;
  }

  // === Alert scanner: every 5 minutes ===
  cron.schedule('*/5 * * * *', async () => {
    try {
      await runAlertScan(client, alertChannel);
    } catch (err) {
      console.error('[scheduler] Alert scan error:', err.message);
    }
  });

  // === Hourly digest ===
  if (digestChannel) {
    cron.schedule('0 * * * *', async () => {
      try {
        await runDigest(client, digestChannel);
      } catch (err) {
        console.error('[scheduler] Digest error:', err.message);
      }
    });
  }

  console.log('[scheduler] Started (alerts every 5m, digest hourly)');
}

async function runAlertScan(client, channelId) {
  const minEdge = parseFloat(process.env.MIN_EDGE || '0.05');
  const minLiquidity = parseFloat(process.env.MIN_LIQUIDITY || '500');
  const minScore = parseFloat(process.env.MIN_SCORE || '30');

  const markets = await polymarket.getMarkets({ limit: 100 });
  const channel = await client.channels.fetch(channelId);
  const now = Date.now();

  for (const market of markets) {
    if (!market.tokens || market.tokens.length === 0) continue;

    // Cooldown check
    const lastAlert = recentAlerts.get(market.condition_id);
    if (lastAlert && now - lastAlert < ALERT_COOLDOWN_MS) continue;

    try {
      const yesToken = market.tokens.find(t => t.outcome === 'Yes') || market.tokens[0];
      const noToken = market.tokens.find(t => t.outcome === 'No') || market.tokens[1];

      const [yesBook, noBook, yesTrades] = await Promise.all([
        polymarket.getOrderBook(yesToken.token_id),
        noToken ? polymarket.getOrderBook(noToken.token_id) : Promise.resolve(null),
        polymarket.getTrades(yesToken.token_id),
      ]);

      const yesMid = quant.midPrice(yesBook);
      const noMid = noBook ? quant.midPrice(noBook) : 1 - yesMid;
      const trueProb = quant.impliedProbability(yesMid, noMid);

      const analysis = await quant.analyzeToken({
        tokenId: yesToken.token_id,
        trueProb,
        orderBook: yesBook,
        trades: yesTrades,
      });

      // Filter: meaningful edge, sufficient liquidity, composite score
      if (
        Math.abs(analysis.edge) >= minEdge &&
        analysis.liquidity >= minLiquidity &&
        analysis.score >= minScore
      ) {
        const embed = buildAlertEmbed(market, analysis, trueProb);
        await channel.send({ embeds: [embed] });
        recentAlerts.set(market.condition_id, now);
        await sleep(500); // rate limit
      }
    } catch (err) {
      // Skip individual market errors silently
    }
  }
}

async function runDigest(client, channelId) {
  const markets = await polymarket.getMarkets({ limit: 100 });
  const channel = await client.channels.fetch(channelId);
  const scored = [];

  for (const market of markets.slice(0, 60)) {
    if (!market.tokens || market.tokens.length === 0) continue;
    try {
      const yesToken = market.tokens.find(t => t.outcome === 'Yes') || market.tokens[0];
      const noToken = market.tokens.find(t => t.outcome === 'No') || market.tokens[1];
      const [yesBook, noBook, yesTrades] = await Promise.all([
        polymarket.getOrderBook(yesToken.token_id),
        noToken ? polymarket.getOrderBook(noToken.token_id) : Promise.resolve(null),
        polymarket.getTrades(yesToken.token_id),
      ]);
      const yesMid = quant.midPrice(yesBook);
      const noMid = noBook ? quant.midPrice(noBook) : 1 - yesMid;
      const trueProb = quant.impliedProbability(yesMid, noMid);
      const analysis = await quant.analyzeToken({
        tokenId: yesToken.token_id,
        trueProb,
        orderBook: yesBook,
        trades: yesTrades,
      });
      scored.push({ market, analysis, trueProb });
    } catch (_) {}
    await sleep(200);
  }

  scored.sort((a, b) => b.analysis.score - a.analysis.score);
  const top5 = scored.slice(0, 5);

  const embed = new EmbedBuilder()
    .setTitle('📊 Hourly Polymarket Digest')
    .setColor(0x7289da)
    .setTimestamp()
    .setFooter({ text: 'Top 5 by composite signal score' });

  for (const { market, analysis, trueProb } of top5) {
    const dir = analysis.edge > 0 ? '🟢 YES' : '🔴 NO';
    embed.addFields({
      name: truncate(market.question, 60),
      value: [
        `${dir} | Mid: ${pct(analysis.mid)} | Fair: ${pct(analysis.fairValue)}`,
        `Edge: **${pct(analysis.edge)}** | Kelly: ${pct(analysis.kelly)} | Score: ${analysis.score.toFixed(0)}`,
        `Liq: $${analysis.liquidity.toFixed(0)} | Spread: ${analysis.spread ? pct(analysis.spread) : 'N/A'}`,
      ].join('\n'),
    });
  }

  await channel.send({ embeds: [embed] });
}

function buildAlertEmbed(market, analysis, trueProb) {
  const dir = analysis.edge > 0 ? '🟢 YES edge' : '🔴 NO edge';
  const color = analysis.edge > 0 ? 0x00b894 : 0xff7675;

  return new EmbedBuilder()
    .setTitle(`🚨 Signal: ${truncate(market.question, 70)}`)
    .setColor(color)
    .setURL(`https://polymarket.com/event/${market.slug || market.condition_id}`)
    .addFields(
      { name: 'Direction', value: dir, inline: true },
      { name: 'Score', value: analysis.score.toFixed(1), inline: true },
      { name: 'Mid price', value: pct(analysis.mid), inline: true },
      { name: 'Fair value', value: pct(analysis.fairValue), inline: true },
      { name: 'Edge', value: `**${pct(analysis.edge)}**`, inline: true },
      { name: 'Half-Kelly', value: pct(analysis.kelly), inline: true },
      { name: 'Near-mid liq', value: `$${analysis.liquidity.toFixed(0)}`, inline: true },
      { name: 'Spread', value: analysis.spread ? pct(analysis.spread) : 'N/A', inline: true },
      { name: 'Vol spike', value: `${analysis.volumeSpike.toFixed(1)}×`, inline: true },
    )
    .setTimestamp()
    .setFooter({ text: 'Polymarket Quant Bot — not financial advice' });
}

const pct = v => `${(v * 100).toFixed(1)}%`;
const truncate = (s, n) => s && s.length > n ? s.slice(0, n - 1) + '…' : (s || '');
const sleep = ms => new Promise(r => setTimeout(r, ms));

module.exports = { start, runAlertScan, runDigest };
