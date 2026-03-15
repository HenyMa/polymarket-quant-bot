const { EmbedBuilder } = require('discord.js');
const polymarket = require('./polymarket');
const quant = require('./quant');

async function handle(interaction) {
  const { commandName } = interaction;
  await interaction.deferReply();

  try {
    if (commandName === 'market') await cmdMarket(interaction);
    else if (commandName === 'top') await cmdTop(interaction);
    else if (commandName === 'kelly') await cmdKelly(interaction);
  } catch (err) {
    console.error(`[commands] ${commandName} error:`, err.message);
    await interaction.editReply({ content: `❌ Error: ${err.message}` });
  }
}

// /market <query> — search and analyze a market
async function cmdMarket(interaction) {
  const query = interaction.options.getString('query');
  const results = await polymarket.searchMarkets(query, 1);
  if (!results.length) {
    return interaction.editReply(`No active markets found matching "${query}".`);
  }

  const market = results[0];
  const embed = await buildMarketEmbed(market);
  await interaction.editReply({ embeds: [embed] });
}

// /top [count] — top markets by edge score
async function cmdTop(interaction) {
  const count = interaction.options.getInteger('count') || 5;
  const markets = await polymarket.getMarkets({ limit: 80 });
  const scored = [];

  for (const market of markets.slice(0, 50)) {
    if (!market.tokens || market.tokens.length === 0) continue;
    try {
      const result = await quickScore(market);
      if (result) scored.push(result);
    } catch (_) {}
    await sleep(150);
  }

  scored.sort((a, b) => b.score - a.score);
  const top = scored.slice(0, Math.min(count, 10));

  if (!top.length) {
    return interaction.editReply('No scoreable markets found right now.');
  }

  const embed = new EmbedBuilder()
    .setTitle(`🏆 Top ${top.length} Markets by Signal Score`)
    .setColor(0x6c5ce7)
    .setTimestamp()
    .setFooter({ text: 'Composite: edge 40% + liquidity 30% + momentum 20% + volume 10%' });

  for (const { market, analysis } of top) {
    const dir = analysis.edge > 0 ? '🟢' : '🔴';
    embed.addFields({
      name: `${dir} ${truncate(market.question, 55)}`,
      value: `Score: **${analysis.score.toFixed(0)}** | Edge: ${pct(analysis.edge)} | Mid: ${pct(analysis.mid)} | Liq: $${analysis.liquidity.toFixed(0)}`,
    });
  }

  await interaction.editReply({ embeds: [embed] });
}

// /kelly <slug> [bankroll] — Kelly sizing for specific market
async function cmdKelly(interaction) {
  const slug = interaction.options.getString('slug');
  const bankroll = interaction.options.getNumber('bankroll') || 1000;

  const market = await polymarket.getMarketBySlug(slug);
  if (!market) return interaction.editReply(`Market not found: \`${slug}\``);

  const embed = await buildMarketEmbed(market, bankroll);
  await interaction.editReply({ embeds: [embed] });
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

async function buildMarketEmbed(market, bankroll = null) {
  const yesToken = market.tokens?.find(t => t.outcome === 'Yes') || market.tokens?.[0];
  const noToken = market.tokens?.find(t => t.outcome === 'No') || market.tokens?.[1];

  if (!yesToken) throw new Error('Market has no outcome tokens');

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

  const dir = analysis.edge > 0 ? '🟢 YES' : (analysis.edge < -0.01 ? '🔴 NO' : '⚪ NEUTRAL');
  const color = analysis.edge > 0.03 ? 0x00b894 : analysis.edge < -0.03 ? 0xff7675 : 0xadb5bd;

  const embed = new EmbedBuilder()
    .setTitle(truncate(market.question, 100))
    .setURL(`https://polymarket.com/event/${market.slug || market.condition_id}`)
    .setColor(color)
    .addFields(
      { name: 'Direction', value: dir, inline: true },
      { name: 'Signal Score', value: analysis.score.toFixed(1) + '/100', inline: true },
      { name: '\u200b', value: '\u200b', inline: true },
      { name: 'YES mid', value: pct(yesMid), inline: true },
      { name: 'Fair value', value: pct(analysis.fairValue), inline: true },
      { name: 'Edge', value: `**${pct(analysis.edge)}**`, inline: true },
      { name: 'Spread', value: analysis.spread ? pct(analysis.spread) : 'N/A', inline: true },
      { name: 'Near-mid liq', value: `$${analysis.liquidity.toFixed(0)}`, inline: true },
      { name: 'Vol spike', value: `${analysis.volumeSpike.toFixed(1)}×`, inline: true },
    );

  // Kelly sizing section
  const kellyFrac = analysis.kelly;
  if (bankroll) {
    const betSize = kellyFrac * bankroll;
    const halfKellyBet = betSize; // already half-Kelly from quant.kelly()
    embed.addFields(
      { name: `Half-Kelly (${bankroll > 0 ? '$' + bankroll : 'bankroll'})`, value: `${pct(kellyFrac)} → **$${halfKellyBet.toFixed(2)}**`, inline: false },
    );
  } else {
    embed.addFields({ name: 'Half-Kelly fraction', value: pct(kellyFrac), inline: true });
  }

  if (market.end_date_iso) {
    embed.setFooter({ text: `Resolves: ${new Date(market.end_date_iso).toDateString()}` });
  }
  embed.setTimestamp();

  return embed;
}

async function quickScore(market) {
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
  return { market, analysis, score: analysis.score };
}

const pct = v => `${(v * 100).toFixed(1)}%`;
const truncate = (s, n) => s && s.length > n ? s.slice(0, n - 1) + '…' : (s || '');
const sleep = ms => new Promise(r => setTimeout(r, ms));

module.exports = { handle };
