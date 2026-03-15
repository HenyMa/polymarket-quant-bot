# Polymarket Quant Discord Bot

A quantitative Discord bot that scans Polymarket for trading signals using Kelly criterion, edge detection, liquidity scoring, and volume analysis.

---

## Features

| Feature | Description |
|---|---|
| **Alert scanner** | Scans 100 markets every 5 min, alerts when edge ≥ threshold |
| **Hourly digest** | Top 5 markets by composite signal score |
| **`/market <query>`** | Full quant analysis for any market |
| **`/top [n]`** | Top N markets by signal score right now |
| **`/kelly <slug> [bankroll]`** | Half-Kelly bet sizing with dollar amount |

---

## Quant Models

### Edge
`edge = fair_value − market_mid_price`

Fair value uses a VWAP (volume-weighted average price) over recent trades. Positive edge → market is underpricing YES.

### Kelly Criterion
`f* = (b·p − q) / b` where `b = 1/price − 1` (net odds), `p` = true probability, `q = 1−p`.

The bot applies **half-Kelly** (`fraction=0.5`) for risk management.

### Composite Score (0–100)
- 40% edge magnitude
- 30% near-mid liquidity (USD within 3¢ of mid)
- 20% price momentum
- 10% volume spike ratio

---

## Setup

### 1. Create a Discord bot

1. Go to https://discord.com/developers/applications
2. New Application → Bot → Reset Token → copy token
3. Enable **Server Members** and **Message Content** intents
4. OAuth2 → URL Generator → `bot` + `applications.commands` scopes
5. Bot permissions: `Send Messages`, `Embed Links`
6. Invite the bot to your server

### 2. Get channel IDs

Enable Discord Developer Mode (User Settings → Advanced → Developer Mode), then right-click any channel and copy its ID.

### 3. Install and configure

```bash
git clone <repo>
cd polymarket-quant-bot
npm install
cp .env.example .env
# Edit .env with your token and channel IDs
```

### 4. Run

```bash
npm start
# or for development with auto-reload:
npm run dev
```

---

## Configuration

All config lives in `.env`:

| Variable | Default | Description |
|---|---|---|
| `DISCORD_TOKEN` | required | Bot token from Discord developer portal |
| `ALERT_CHANNEL_ID` | required | Channel for real-time alerts |
| `DIGEST_CHANNEL_ID` | optional | Channel for hourly digest |
| `MIN_EDGE` | `0.05` | Minimum edge (5%) to trigger alert |
| `MIN_LIQUIDITY` | `500` | Minimum near-mid liquidity in USD |
| `MIN_SCORE` | `30` | Minimum composite score (0–100) |

---

## Slash Commands

```
/market query:bitcoin          — Search + full analysis
/top count:10                  — Top 10 by signal score
/kelly slug:will-btc-hit-100k bankroll:5000
```

---

## Project Structure

```
bot.js          — Entry point, Discord client, slash command registration
polymarket.js   — Polymarket CLOB + Gamma API client
quant.js        — Kelly, edge, fair value, liquidity, momentum models
scheduler.js    — Alert scanner (every 5m) + hourly digest
commands.js     — Slash command handlers
.env.example    — Config template
```

---

## Disclaimer

This bot is for informational purposes only and does not constitute financial advice. Prediction markets carry significant risk. Always do your own research.
