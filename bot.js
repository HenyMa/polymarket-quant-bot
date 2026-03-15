require('dotenv').config();
const { Client, GatewayIntentBits, REST, Routes, SlashCommandBuilder } = require('discord.js');
const scheduler = require('./scheduler');
const commands = require('./commands');

const client = new Client({ intents: [GatewayIntentBits.Guilds] });

// Register slash commands on startup
const rest = new REST({ version: '10' }).setToken(process.env.DISCORD_TOKEN);

const slashCommands = [
  new SlashCommandBuilder()
    .setName('market')
    .setDescription('Get quant analysis for a Polymarket market')
    .addStringOption(opt =>
      opt.setName('query').setDescription('Market keyword or slug').setRequired(true)
    ),
  new SlashCommandBuilder()
    .setName('top')
    .setDescription('Top N markets by edge score right now')
    .addIntegerOption(opt =>
      opt.setName('count').setDescription('How many to show (default 5)').setRequired(false)
    ),
  new SlashCommandBuilder()
    .setName('kelly')
    .setDescription('Kelly criterion bet sizing for a market')
    .addStringOption(opt =>
      opt.setName('slug').setDescription('Exact market slug').setRequired(true)
    )
    .addNumberOption(opt =>
      opt.setName('bankroll').setDescription('Bankroll in USD').setRequired(false)
    ),
].map(cmd => cmd.toJSON());

client.once('ready', async () => {
  console.log(`[bot] Logged in as ${client.user.tag}`);

  try {
    await rest.put(
      Routes.applicationCommands(client.user.id),
      { body: slashCommands }
    );
    console.log('[bot] Slash commands registered');
  } catch (err) {
    console.error('[bot] Failed to register commands:', err);
  }

  // Start scheduled jobs (alerts + hourly digest)
  scheduler.start(client);
});

client.on('interactionCreate', async interaction => {
  if (!interaction.isChatInputCommand()) return;
  await commands.handle(interaction);
});

client.login(process.env.DISCORD_TOKEN);
