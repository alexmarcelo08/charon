import { Events, MessageFlags, SlashCommandBuilder } from 'discord.js';
import { now, json, parseNumericInput } from '../utils.js';
import { escapeMarkdown, fmtPct } from '../format.js';
import { db } from '../db/connection.js';
import {
  activeStrategy,
  boolSetting,
  numSetting,
  setActiveStrategy,
  setSetting,
  strategyById,
  updateStrategyConfig,
} from '../db/settings.js';
import { candidateById, latestCandidateByMint, updateCandidateStatus } from '../db/candidates.js';
import { logDecisionEvent, storeDecision } from '../db/decisions.js';
import { createTradeIntent } from '../db/intents.js';
import {
  canOpenMorePositions,
  createDryRunPosition,
  openPositionCount,
  tradingMode,
} from '../db/positions.js';
import { refreshPosition } from '../execution/positions.js';
import { executeConfirmedIntent, executeLiveBuy, executeLiveSell, rejectIntent } from '../execution/router.js';
import { runLearning, sendLessons } from '../learning/commands.js';
import { fetchWalletPnl } from '../enrichment/wallets.js';
import {
  agentComponents,
  agentText,
  candidateComponents,
  filtersComponents,
  filtersText,
  mainMenuText,
  menuComponents,
  navComponents,
  positionComponents,
  positionsText,
  strategyBooleanKeys,
  strategyComponents,
  strategyMenuText,
  strategyNumericLabels,
  tpSlComponents,
  walletsText,
} from './components.js';
import {
  client,
  interactionAuthorizationError,
  registerDiscordCommands,
  rejectUnauthorizedInteraction,
  sendInteractionNotice,
} from './client.js';
import { candidateSummary, formatPosition } from './format.js';
import { handleStrategyModal, showStrategyInputModal } from './modals.js';
import { sendBatch, sendInteraction, sendPositionOpen, sendTradeIntent } from './send.js';

const STRATEGY_CHOICES = [
  { name: 'Sniper', value: 'sniper' },
  { name: 'Dip Buy', value: 'dip_buy' },
  { name: 'Smart Money', value: 'smart_money' },
  { name: 'Degen', value: 'degen' },
];

const FILTER_KEYS = new Set([
  'min_fee_claim_sol',
  'min_mcap_usd',
  'max_mcap_usd',
  'min_gmgn_total_fee_sol',
  'min_graduated_volume_usd',
  'max_top20_holder_percent',
  'min_saved_wallet_holders',
  'trending_enabled',
  'trending_source',
  'trending_allow_degen',
  'trending_interval',
  'trending_limit',
  'trending_order_by',
  'trending_min_volume_usd',
  'trending_min_swaps',
  'trending_max_rug_ratio',
  'trending_max_bundler_rate',
  'trading_mode',
  'llm_min_confidence',
  'llm_candidate_pick_count',
  'llm_candidate_max_age_ms',
  'max_open_positions',
  'dry_run_buy_sol',
  'default_tp_percent',
  'default_sl_percent',
  'default_trailing_enabled',
  'default_trailing_percent',
]);

export const slashCommands = [
  new SlashCommandBuilder().setName('menu').setDescription('Open the Charon control menu'),
  new SlashCommandBuilder()
    .setName('strategy')
    .setDescription('Show or switch the active strategy')
    .addStringOption(option => option.setName('id').setDescription('Strategy').addChoices(...STRATEGY_CHOICES)),
  new SlashCommandBuilder()
    .setName('stratset')
    .setDescription('Set one strategy value')
    .addStringOption(option => option.setName('strategy').setDescription('Strategy').setRequired(true).addChoices(...STRATEGY_CHOICES))
    .addStringOption(option => option.setName('key').setDescription('Configuration key').setRequired(true))
    .addStringOption(option => option.setName('value').setDescription('New value').setRequired(true)),
  new SlashCommandBuilder().setName('positions').setDescription('Show recent positions'),
  new SlashCommandBuilder()
    .setName('candidate')
    .setDescription('Show the latest candidate for a token mint')
    .addStringOption(option => option.setName('mint').setDescription('Solana token mint').setRequired(true)),
  new SlashCommandBuilder().setName('filters').setDescription('Show active filters'),
  new SlashCommandBuilder().setName('pnl').setDescription('Show saved-wallet PnL'),
  new SlashCommandBuilder()
    .setName('learn')
    .setDescription('Run a manual learning report')
    .addStringOption(option => option.setName('window').setDescription('Window such as 12h, 1d, or 7d')),
  new SlashCommandBuilder().setName('lessons').setDescription('Show active screening lessons'),
  new SlashCommandBuilder()
    .setName('setfilter')
    .setDescription('Set a global filter value')
    .addStringOption(option => option.setName('name').setDescription('Filter name').setRequired(true))
    .addStringOption(option => option.setName('value').setDescription('New value').setRequired(true)),
  new SlashCommandBuilder()
    .setName('walletadd')
    .setDescription('Save a wallet for exposure and PnL')
    .addStringOption(option => option.setName('label').setDescription('Short wallet label').setRequired(true))
    .addStringOption(option => option.setName('address').setDescription('Solana wallet address').setRequired(true)),
  new SlashCommandBuilder()
    .setName('walletremove')
    .setDescription('Remove a saved wallet')
    .addStringOption(option => option.setName('label').setDescription('Saved wallet label').setRequired(true)),
  new SlashCommandBuilder().setName('wallets').setDescription('List saved wallets'),
].map(command => command.toJSON());

let setupPromise;

export function setupDiscord() {
  if (!setupPromise) {
    client.on(Events.InteractionCreate, interaction => {
      handleInteraction(interaction).catch(error => handleInteractionError(interaction, error));
    });
    client.on(Events.Error, error => console.log(`[discord] client ${error.message}`));
    setupPromise = registerDiscordCommands(slashCommands).then(scope => {
      console.log(`[discord] ${slashCommands.length} commands registered (${scope})`);
    });
  }
  return setupPromise;
}

async function handleInteraction(interaction) {
  const authorizationError = interactionAuthorizationError(interaction);
  if (authorizationError) return rejectUnauthorizedInteraction(interaction, authorizationError);

  if (interaction.isModalSubmit()) {
    if (interaction.customId.startsWith('strategy:modal:')) return handleStrategyModal(interaction);
    return interaction.reply({ content: 'Unknown form.', flags: MessageFlags.Ephemeral });
  }

  if (interaction.isChatInputCommand()) {
    await interaction.deferReply();
    return handleSlashCommand(interaction);
  }

  if (!interaction.isButton() && !interaction.isStringSelectMenu()) return null;

  if (interaction.isStringSelectMenu() && interaction.customId === 'strategy:input') {
    return showStrategyInputModal(interaction, interaction.values[0]);
  }

  await interaction.deferUpdate();
  const data = interaction.isStringSelectMenu()
    ? `${interaction.customId}:${interaction.values[0]}`
    : interaction.customId;
  return handleComponent(interaction, data);
}

async function handleInteractionError(interaction, error) {
  console.log(`[discord] interaction ${error.stack || error.message}`);
  const text = `Command failed: ${escapeMarkdown(error.message || 'unknown error')}`;
  try {
    if (interaction.deferred || interaction.replied) await sendInteractionNotice(interaction, text);
    else await rejectUnauthorizedInteraction(interaction, text);
  } catch (replyError) {
    console.log(`[discord] error reply ${replyError.message}`);
  }
}

async function handleSlashCommand(interaction) {
  const name = interaction.commandName;
  if (name === 'menu') return sendInteraction(interaction, mainMenuText(), menuComponents());
  if (name === 'positions') return sendPositions(interaction);
  if (name === 'filters') return sendInteraction(interaction, filtersText(), filtersComponents());
  if (name === 'strategy') {
    const id = interaction.options.getString('id');
    if (id) setActiveStrategy(id);
    return sendInteraction(interaction, strategyMenuText(), strategyComponents());
  }
  if (name === 'stratset') return setStrategyFromCommand(interaction);
  if (name === 'pnl') return sendPnl(interaction);
  if (name === 'learn') return runLearning(interaction, interaction.options.getString('window') || '12h');
  if (name === 'lessons') return sendLessons(interaction);
  if (name === 'candidate') {
    const row = latestCandidateByMint(interaction.options.getString('mint'));
    if (!row) return sendInteraction(interaction, 'Candidate not found.');
    return sendCandidate(interaction, row.id);
  }
  if (name === 'walletadd') {
    const label = interaction.options.getString('label').trim();
    const address = interaction.options.getString('address').trim();
    db.prepare(`
      INSERT INTO saved_wallets (label, address, created_at_ms) VALUES (?, ?, ?)
      ON CONFLICT(label) DO UPDATE SET address = excluded.address
    `).run(label, address, now());
    return sendInteraction(interaction, `Saved wallet **${escapeMarkdown(label)}**.`);
  }
  if (name === 'walletremove') {
    const label = interaction.options.getString('label').trim();
    db.prepare('DELETE FROM saved_wallets WHERE label = ?').run(label);
    return sendInteraction(interaction, `Removed **${escapeMarkdown(label)}**.`);
  }
  if (name === 'wallets') return sendInteraction(interaction, walletsText(), navComponents());
  if (name === 'setfilter') {
    const key = interaction.options.getString('name');
    const value = interaction.options.getString('value');
    if (!FILTER_KEYS.has(key)) return sendInteraction(interaction, `Unknown filter: \`${escapeMarkdown(key)}\`.`);
    setSetting(key, value === 'off' ? '0' : value);
    return sendInteraction(interaction, filtersText(), filtersComponents());
  }
  return sendInteraction(interaction, 'Unknown command.');
}

async function setStrategyFromCommand(interaction) {
  const id = interaction.options.getString('strategy');
  const key = interaction.options.getString('key');
  const raw = interaction.options.getString('value');
  const strategy = strategyById(id);
  if (!strategy) return sendInteraction(interaction, `Strategy \`${escapeMarkdown(id)}\` not found.`);
  const next = { ...strategy };
  delete next.id;
  delete next.name;
  delete next.enabled;

  if (strategyNumericLabels[key]) {
    const value = parseNumericInput(raw);
    if (value == null || !Number.isFinite(value)) return sendInteraction(interaction, 'Invalid numeric value.');
    next[key] = value;
  } else if (strategyBooleanKeys.has(key)) {
    const normalized = raw.toLowerCase();
    if (!['true', 'false', '1', '0', 'yes', 'no', 'on', 'off'].includes(normalized)) {
      return sendInteraction(interaction, 'Boolean values: true, false, yes, no, on, or off.');
    }
    next[key] = ['true', '1', 'yes', 'on'].includes(normalized);
  } else {
    return sendInteraction(interaction, `Unknown strategy key: \`${escapeMarkdown(key)}\`.`);
  }
  updateStrategyConfig(id, next);
  return sendInteraction(interaction, `Updated **${escapeMarkdown(id)}.${escapeMarkdown(key)}** = ${escapeMarkdown(raw)}\n\n${strategyMenuText()}`, strategyComponents());
}

async function handleComponent(interaction, data) {
  if (data === 'noop') return null;
  if (data === 'menu:main') return sendInteraction(interaction, mainMenuText(), menuComponents());
  if (data === 'menu:agent') return sendInteraction(interaction, agentText(), agentComponents());
  if (data === 'menu:filters') return sendInteraction(interaction, filtersText(), filtersComponents());
  if (data === 'menu:strategy') return sendInteraction(interaction, strategyMenuText(), strategyComponents());
  if (data === 'menu:wallets') return sendInteraction(interaction, walletsText(), navComponents());
  if (data === 'menu:positions') return sendInteraction(interaction, positionsText(), navComponents());
  if (data === 'menu:pnl') return sendPnl(interaction);
  if (data === 'toggle:agent') {
    setSetting('agent_enabled', boolSetting('agent_enabled', true) ? 'false' : 'true');
    return sendInteraction(interaction, agentText(), agentComponents());
  }
  if (data === 'toggle:trending_enabled' || data === 'toggle:trending_allow_degen') {
    const key = data.replace('toggle:', '');
    setSetting(key, boolSetting(key, key === 'trending_enabled') ? 'false' : 'true');
    return sendInteraction(interaction, filtersText(), filtersComponents());
  }
  if (data.startsWith('strategy:select:')) {
    setActiveStrategy(data.replace('strategy:select:', ''));
    return sendInteraction(interaction, strategyMenuText(), strategyComponents());
  }
  if (data.startsWith('stratcfg:')) return toggleStrategySetting(interaction, data.replace('stratcfg:', ''));

  const [kind, id, value] = data.split(':');
  if (kind === 'set') return updateSettingFromComponent(interaction, id, value);
  if (kind === 'batch') return sendBatch(interaction, Number(id));
  if (kind === 'intent') {
    if (value === 'confirm') return executeConfirmedIntent(interaction, Number(id));
    if (value === 'reject') return rejectIntent(interaction, Number(id));
  }
  if (kind === 'cand') return sendCandidate(interaction, Number(id));
  if (kind === 'ign') {
    updateCandidateStatus(Number(id), 'ignored');
    return sendInteractionNotice(interaction, 'Ignored candidate.');
  }
  if (kind === 'buy') return handleManualBuy(interaction, Number(id));
  if (kind === 'tpsl') return sendInteraction(interaction, agentText(), tpSlComponents());
  if (kind === 'pos') return sendPosition(interaction, Number(id));
  if (kind === 'sell') return closePosition(interaction, Number(id), 'MANUAL');
  if (kind === 'tp') return updatePositionRule(interaction, Number(id), 'tp_percent', Number(value));
  if (kind === 'sl') return updatePositionRule(interaction, Number(id), 'sl_percent', Number(value));
  if (kind === 'trail') return toggleTrailing(interaction, Number(id));
  return sendInteractionNotice(interaction, 'Unknown control.');
}

async function toggleStrategySetting(interaction, key) {
  if (!strategyBooleanKeys.has(key)) return sendInteractionNotice(interaction, 'Unknown strategy setting.');
  const strategy = activeStrategy();
  const next = { ...strategy, [key]: !strategy[key] };
  delete next.id;
  delete next.name;
  delete next.enabled;
  updateStrategyConfig(strategy.id, next);
  return sendInteraction(interaction, strategyMenuText(), strategyComponents());
}

async function updateSettingFromComponent(interaction, key, value) {
  if (!FILTER_KEYS.has(key) || value == null) return sendInteractionNotice(interaction, 'Unknown setting.');
  setSetting(key, value);
  const agentKeys = new Set([
    'default_tp_percent',
    'default_sl_percent',
    'default_trailing_enabled',
    'dry_run_buy_sol',
    'trading_mode',
    'llm_min_confidence',
    'llm_candidate_pick_count',
    'llm_candidate_max_age_ms',
    'max_open_positions',
  ]);
  return agentKeys.has(key)
    ? sendInteraction(interaction, agentText(), agentComponents())
    : sendInteraction(interaction, filtersText(), filtersComponents());
}

async function handleManualBuy(interaction, candidateId) {
  const row = candidateById(candidateId);
  if (!row) return sendInteractionNotice(interaction, 'Candidate not found.');
  if (!canOpenMorePositions()) {
    return sendInteractionNotice(interaction, `Max open positions reached (${openPositionCount()}/${numSetting('max_open_positions', 3)}).`);
  }
  const candidate = row.candidate;
  const decision = {
    verdict: 'BUY',
    confidence: 100,
    reason: 'Manual buy',
    risks: [],
    suggested_tp_percent: numSetting('default_tp_percent', 50),
    suggested_sl_percent: numSetting('default_sl_percent', -25),
  };
  decision.id = storeDecision(row.id, candidate, decision);
  const mode = tradingMode();
  if (mode === 'live') {
    await executeLiveBuy(row, decision, 'manual', [row], row.id);
    return sendInteractionNotice(interaction, 'Live buy submitted.');
  }
  if (mode === 'confirm') {
    const intentId = createTradeIntent(row.id, candidate, decision, mode, 'pending_confirmation');
    logDecisionEvent({
      batchId: null,
      triggerCandidateId: row.id,
      selectedRow: row,
      rows: [row],
      decision,
      mode,
      action: 'manual_confirm_intent_created',
      execution: { intentId },
    });
    await sendTradeIntent(intentId, candidate, decision);
    return sendInteractionNotice(interaction, `Trade intent #${intentId} created.`);
  }
  const positionId = await createDryRunPosition(row.id, candidate, decision, 'manual_buy');
  logDecisionEvent({
    batchId: null,
    triggerCandidateId: row.id,
    selectedRow: row,
    rows: [row],
    decision,
    mode,
    action: 'manual_dry_run_entry',
    execution: { positionId },
  });
  await sendPositionOpen(positionId).catch(error => console.log(`[discord] position alert ${error.message}`));
  return sendInteractionNotice(interaction, `Dry-run position #${positionId} opened.`);
}

export async function sendCandidate(interaction, id) {
  const row = candidateById(id);
  if (!row) return sendInteraction(interaction, 'Candidate not found.');
  const decision = db.prepare('SELECT * FROM llm_decisions WHERE candidate_id = ? ORDER BY id DESC LIMIT 1').get(id);
  return sendInteraction(interaction, candidateSummary(row.candidate, decision), candidateComponents(id, decision));
}

export async function sendPositions(interaction) {
  const rows = allPositions(12);
  const text = rows.length ? rows.map(formatPosition).join('\n\n') : 'No positions yet.';
  return sendInteraction(interaction, `📍 **Positions**\n\n${text}`);
}

export async function sendPosition(interaction, id) {
  let row = db.prepare('SELECT * FROM dry_run_positions WHERE id = ?').get(id);
  if (!row) return sendInteraction(interaction, 'Position not found.');
  if (row.status === 'open') {
    const refreshed = await refreshPosition(row, { autoExit: row.execution_mode !== 'live' }).catch(error => {
      console.log(`[position] refresh ${id} ${error.message}`);
      return null;
    });
    if (refreshed) row = { ...row, ...refreshed };
  }
  return sendInteraction(interaction, formatPosition(row), row.status === 'open' ? positionComponents(id) : []);
}

export async function closePosition(interaction, id, reason) {
  const row = db.prepare('SELECT * FROM dry_run_positions WHERE id = ?').get(id);
  if (!row || row.status !== 'open') return sendInteractionNotice(interaction, 'Open position not found.');
  const result = await refreshPosition(row, { autoExit: false });
  const price = result?.price ?? row.high_water_price ?? row.entry_price;
  const mcap = result?.mcap ?? row.high_water_mcap ?? row.entry_mcap;
  const pnlPercent = row.entry_mcap ? (Number(mcap) / Number(row.entry_mcap) - 1) * 100 : 0;
  const pnlSol = Number(row.size_sol) * pnlPercent / 100;
  let sell = null;
  if (row.execution_mode === 'live') sell = await executeLiveSell(row, reason);
  db.prepare(`
    UPDATE dry_run_positions
    SET status = 'closed', closed_at_ms = ?, exit_price = ?, exit_mcap = ?, exit_reason = ?,
        pnl_percent = ?, pnl_sol = ?, exit_signature = ?
    WHERE id = ?
  `).run(now(), price, mcap, reason, pnlPercent, pnlSol, sell?.signature || null, id);
  db.prepare(`
    INSERT INTO dry_run_trades (position_id, mint, side, at_ms, price, mcap, size_sol, token_amount_est, reason, payload_json)
    VALUES (?, ?, 'sell', ?, ?, ?, ?, ?, ?, ?)
  `).run(id, row.mint, now(), price, mcap, row.size_sol, row.token_amount_est, reason, json({ pnlPercent, pnlSol, sell }));
  const label = row.execution_mode === 'live' ? 'Closed live position' : 'Closed dry-run position';
  return sendInteraction(interaction, `${label} #${id}: ${escapeMarkdown(reason)} ${fmtPct(pnlPercent)}`, []);
}

export async function updatePositionRule(interaction, id, field, nextValue) {
  if (!Number.isFinite(nextValue)) return sendInteractionNotice(interaction, 'Invalid value.');
  db.prepare(`UPDATE dry_run_positions SET ${field} = ? WHERE id = ?`).run(nextValue, id);
  const row = db.prepare('SELECT * FROM dry_run_positions WHERE id = ?').get(id);
  if (row) {
    db.prepare(`
      INSERT INTO tp_sl_rules (position_id, tp_percent, sl_percent, trailing_enabled, trailing_percent, updated_at_ms)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(position_id) DO UPDATE SET
        tp_percent = excluded.tp_percent,
        sl_percent = excluded.sl_percent,
        trailing_enabled = excluded.trailing_enabled,
        trailing_percent = excluded.trailing_percent,
        updated_at_ms = excluded.updated_at_ms
    `).run(id, row.tp_percent, row.sl_percent, row.trailing_enabled, row.trailing_percent, now());
  }
  return sendPosition(interaction, id);
}

export async function toggleTrailing(interaction, id) {
  const row = db.prepare('SELECT * FROM dry_run_positions WHERE id = ?').get(id);
  if (!row) return sendInteractionNotice(interaction, 'Position not found.');
  const next = row.trailing_enabled ? 0 : 1;
  db.prepare('UPDATE dry_run_positions SET trailing_enabled = ? WHERE id = ?').run(next, id);
  db.prepare(`
    INSERT INTO tp_sl_rules (position_id, tp_percent, sl_percent, trailing_enabled, trailing_percent, updated_at_ms)
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(position_id) DO UPDATE SET
      tp_percent = excluded.tp_percent,
      sl_percent = excluded.sl_percent,
      trailing_enabled = excluded.trailing_enabled,
      trailing_percent = excluded.trailing_percent,
      updated_at_ms = excluded.updated_at_ms
  `).run(id, row.tp_percent, row.sl_percent, next, row.trailing_percent, now());
  return sendPosition(interaction, id);
}

async function sendPnl(interaction) {
  const wallets = savedWallets();
  if (!wallets.length) return sendInteraction(interaction, '📊 **PnL**\n\nNo saved wallets. Use `/walletadd`.');
  await sendInteraction(interaction, 'Calculating saved-wallet PnL...');
  const chunks = [];
  for (const wallet of wallets) {
    const pnl = await fetchWalletPnl(wallet.address).catch(() => null);
    if (!pnl) {
      chunks.push(`• **${escapeMarkdown(wallet.label)}**: no data`);
      continue;
    }
    chunks.push([
      `• **${escapeMarkdown(wallet.label)}**`,
      `Win: ${fmtPct(pnl.winRate)} · PnL: ${fmtPct(pnl.totalPnlPercent)}`,
      `Trades: ${pnl.totalTrades} · Wins: ${pnl.wins}`,
    ].join('\n'));
  }
  return sendInteraction(interaction, `📊 **PnL**\n\n${chunks.join('\n\n')}`, navComponents());
}

function allPositions(limit = 10) {
  return db.prepare('SELECT * FROM dry_run_positions ORDER BY id DESC LIMIT ?').all(limit);
}

function savedWallets() {
  return db.prepare('SELECT * FROM saved_wallets ORDER BY label').all();
}
