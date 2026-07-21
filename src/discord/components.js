import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  StringSelectMenuBuilder,
} from 'discord.js';
import { escapeMarkdown, fmtPct, fmtSol, fmtUsd, short } from '../format.js';
import { activeStrategy, allStrategies, boolSetting, numSetting, setting } from '../db/settings.js';
import { allPositions, openPositionCount, tradingMode } from '../db/positions.js';
import { savedWallets } from '../enrichment/wallets.js';
import { gmgnStatusText } from '../enrichment/gmgn.js';
import { ENABLE_LLM, LLM_API_KEY } from '../config.js';
import { formatPosition } from './format.js';

function button(label, customId, style = ButtonStyle.Secondary, disabled = false) {
  return new ButtonBuilder().setLabel(label).setCustomId(customId).setStyle(style).setDisabled(disabled);
}

function row(...components) {
  return new ActionRowBuilder().addComponents(components);
}

function select(customId, placeholder, options) {
  return new StringSelectMenuBuilder()
    .setCustomId(customId)
    .setPlaceholder(placeholder)
    .addOptions(options);
}

export function menuComponents() {
  return [
    row(
      button('Strategy', 'menu:strategy', ButtonStyle.Primary),
      button('Agent', 'menu:agent', ButtonStyle.Primary),
      button('Filters', 'menu:filters', ButtonStyle.Primary),
    ),
    row(
      button('Wallets', 'menu:wallets'),
      button('Positions', 'menu:positions'),
      button('PnL', 'menu:pnl'),
    ),
  ];
}

export function filtersText() {
  const strat = activeStrategy();
  return [
    `⚙️ **Charon Filters** (${escapeMarkdown(strat.name)})`,
    `Min claim fee: ${fmtSol(strat.min_fee_claim_sol)} SOL`,
    `Min mcap: ${fmtUsd(strat.min_mcap_usd)}`,
    `Max mcap: ${strat.max_mcap_usd > 0 ? fmtUsd(strat.max_mcap_usd) : 'off'}`,
    `Min trading fees: ${fmtSol(strat.min_gmgn_total_fee_sol)} SOL`,
    `Min grad volume: ${fmtUsd(strat.min_graduated_volume_usd)}`,
    `Min holders: ${strat.min_holders || 'off'}`,
    `Max holder: ${strat.max_top20_holder_percent < 100 ? fmtPct(strat.max_top20_holder_percent) : 'off'}`,
    `Min saved holders: ${strat.min_saved_wallet_holders || 'off'}`,
    strat.max_ath_distance_pct < 0 ? `Max ATH distance: ${strat.max_ath_distance_pct}%` : null,
    '',
    `Min sources: ${strat.min_source_count}`,
    `Fee required: ${strat.require_fee_claim ? 'yes' : 'no'}`,
    '',
    `Trending: **${boolSetting('trending_enabled', true) ? 'on' : 'off'}** · Source: **${escapeMarkdown(setting('trending_source', 'jupiter'))}**`,
    `GMGN status: token-info ${escapeMarkdown(gmgnStatusText('token'))} · trending ${escapeMarkdown(gmgnStatusText('trending'))}`,
    `Trending interval: ${escapeMarkdown(setting('trending_interval', '5m'))} · Limit: ${numSetting('trending_limit', 100)}`,
    `Min trend volume: ${fmtUsd(strat.trending_min_volume_usd)} · Min swaps: ${strat.trending_min_swaps}`,
    `Max trend rug: ${fmtPct(strat.trending_max_rug_ratio * 100)} · Max bundler: ${fmtPct(strat.trending_max_bundler_rate * 100)}`,
  ].filter(value => value !== null).join('\n');
}

export const strategyNumericLabels = {
  min_fee_claim_sol: 'minimum creator fee-claim SOL',
  min_mcap_usd: 'minimum mcap USD',
  max_mcap_usd: 'maximum mcap USD',
  min_gmgn_total_fee_sol: 'minimum total trading fees SOL',
  min_graduated_volume_usd: 'minimum graduated volume USD',
  min_holders: 'minimum holders',
  max_top20_holder_percent: 'maximum top holder percent',
  min_saved_wallet_holders: 'minimum saved-wallet holders',
  max_ath_distance_pct: 'maximum ATH distance percent',
  min_source_count: 'minimum source count',
  token_age_max_ms: 'maximum token age milliseconds',
  trending_min_volume_usd: 'minimum trending volume USD',
  trending_min_swaps: 'minimum trending swaps',
  trending_max_rug_ratio: 'maximum trending rug ratio',
  trending_max_bundler_rate: 'maximum trending bundler rate',
  llm_min_confidence: 'LLM minimum confidence percent',
  position_size_sol: 'position size SOL',
  max_open_positions: 'maximum open positions',
  tp_percent: 'take profit percent',
  sl_percent: 'stop loss percent',
  trailing_percent: 'trailing percent',
  partial_tp_at_percent: 'partial TP trigger percent',
  partial_tp_sell_percent: 'partial TP sell percent',
  max_hold_ms: 'maximum hold milliseconds',
};

export const strategyBooleanKeys = new Set([
  'trailing_enabled',
  'partial_tp',
  'use_llm',
  'require_fee_claim',
]);

export function filtersComponents() {
  return [
    row(button('Configure in Strategy', 'menu:strategy', ButtonStyle.Primary)),
    row(
      button('Trend On/Off', 'toggle:trending_enabled'),
      button('Use Jupiter', 'set:trending_source:jupiter'),
      button('Use GMGN', 'set:trending_source:gmgn'),
    ),
    row(
      button('Trend 5m', 'set:trending_interval:5m'),
      button('Trend 1h', 'set:trending_interval:1h'),
      button('Trend 6h', 'set:trending_interval:6h'),
    ),
    row(button('Back', 'menu:main')),
  ];
}

export function agentText() {
  const strat = activeStrategy();
  return [
    '🛶 **Charon Agent**',
    `Strategy: **${escapeMarkdown(strat.name)}**`,
    `Agent: **${boolSetting('agent_enabled', true) ? 'on' : 'off'}**`,
    `Mode: **${escapeMarkdown(tradingMode())}**`,
    `LLM: **${strat.use_llm && ENABLE_LLM && LLM_API_KEY ? 'configured' : 'disabled'}**`,
    `Confidence: ${fmtPct(strat.llm_min_confidence || numSetting('llm_min_confidence', 75))}`,
    `Open positions: ${openPositionCount()}/${strat.max_open_positions || 'unlimited'}`,
    `Batch candidates: ${numSetting('llm_candidate_pick_count', 10)}`,
    `Candidate freshness: ${Math.round(numSetting('llm_candidate_max_age_ms', 600000) / 1000)}s`,
    `Size: ${fmtSol(strat.position_size_sol)} SOL`,
    `TP/SL: ${fmtPct(strat.tp_percent)} / ${fmtPct(strat.sl_percent)}`,
    `Trailing: ${strat.trailing_enabled ? fmtPct(strat.trailing_percent) : 'off'}`,
  ].join('\n');
}

export function agentComponents() {
  const mode = tradingMode();
  const maxPositions = String(numSetting('max_open_positions', 3));
  const batch = String(numSetting('llm_candidate_pick_count', 10));
  const freshness = String(numSetting('llm_candidate_max_age_ms', 600000));
  return [
    row(
      button('Toggle Agent', 'toggle:agent', ButtonStyle.Primary),
      button('Back', 'menu:main'),
    ),
    row(select('set:trading_mode', 'Trading mode', ['dry_run', 'confirm', 'live'].map(value => ({
      label: value.replace('_', ' '), value, default: value === mode,
    })))),
    row(select('set:max_open_positions', 'Maximum open positions', ['1', '3', '5'].map(value => ({
      label: `${value} positions`, value, default: value === maxPositions,
    })))),
    row(select('set:llm_candidate_pick_count', 'LLM batch size', ['5', '10'].map(value => ({
      label: `${value} candidates`, value, default: value === batch,
    })))),
    row(select('set:llm_candidate_max_age_ms', 'Candidate freshness', [
      { label: '5 minutes', value: '300000' },
      { label: '10 minutes', value: '600000' },
      { label: '20 minutes', value: '1200000' },
    ].map(option => ({ ...option, default: option.value === freshness })))),
  ];
}

export function navComponents(extraButtons = []) {
  return [
    ...(extraButtons.length ? [row(...extraButtons)] : []),
    row(button('Back', 'menu:main')),
  ];
}

export function mainMenuText() {
  return '🛶 **Charon**\nDiscord trench agent online.';
}

export function walletsText() {
  const rows = savedWallets();
  const body = rows.length
    ? rows.map(item => `• **${escapeMarkdown(item.label)}**: \`${escapeMarkdown(item.address)}\``).join('\n')
    : 'No saved wallets. Use `/walletadd label address`.';
  return `👛 **Saved Wallets**\n\n${body}`;
}

export function positionsText() {
  const rows = allPositions(12);
  const text = rows.length ? rows.map(formatPosition).join('\n\n') : 'No positions yet.';
  return `📍 **Positions**\n\n${text}`;
}

function formatStrategyValue(key, value) {
  if (key === 'max_hold_ms' || key === 'token_age_max_ms') return value > 0 ? `${Math.round(value / 60000)}m` : 'off';
  if (key.includes('percent') || key.includes('pct')) return `${value}%`;
  if (key.includes('sol')) return `${value} SOL`;
  if (key.includes('usd')) return value > 0 ? `$${Number(value).toLocaleString()}` : 'off';
  return String(value);
}

export function strategyMenuText() {
  const strat = activeStrategy();
  const all = allStrategies();
  const entryIcons = { immediate: '⚡', wait_for_dip: '📉', after_confirmation: '🧠' };
  return [
    '🎯 **Strategy**',
    '',
    `Active: **${escapeMarkdown(strat.name)}**`,
    `Entry: ${entryIcons[strat.entry_mode] || '?'} ${escapeMarkdown(strat.entry_mode)}`,
    `Min sources: ${strat.min_source_count}`,
    `Fee required: ${strat.require_fee_claim ? 'yes' : 'no'}`,
    `Size: ${fmtSol(strat.position_size_sol)} SOL`,
    `TP/SL: ${fmtPct(strat.tp_percent)} / ${fmtPct(strat.sl_percent)}`,
    `Trailing: ${strat.trailing_enabled ? fmtPct(strat.trailing_percent) : 'off'}`,
    `Max positions: ${strat.max_open_positions}`,
    strat.min_holders > 0 ? `Min holders: ${strat.min_holders}` : null,
    strat.max_ath_distance_pct < 0 ? `Max ATH distance: ${strat.max_ath_distance_pct}%` : null,
    strat.partial_tp ? `Partial TP: ${strat.partial_tp_sell_percent}% at ${fmtPct(strat.partial_tp_at_percent)}` : null,
    strat.max_hold_ms > 0 ? `Max hold: ${Math.round(strat.max_hold_ms / 60000)}m` : null,
    strat.use_llm ? `LLM: yes (min ${strat.llm_min_confidence}%)` : 'LLM: no (rule-based)',
    '',
    ...all.map(item => `${item.enabled ? '▶' : '○'} ${escapeMarkdown(item.name)}`),
  ].filter(value => value !== null).join('\n');
}

export function strategyComponents() {
  const strat = activeStrategy();
  const strategies = allStrategies();
  const settingOptions = Object.entries(strategyNumericLabels).map(([key, label]) => ({
    label: label.slice(0, 100),
    value: key,
    description: `Current: ${formatStrategyValue(key, strat[key])}`.slice(0, 100),
  }));
  return [
    row(select('strategy:select', 'Select strategy', strategies.map(item => ({
      label: item.name.slice(0, 100), value: item.id, default: Boolean(item.enabled),
    })))),
    row(select('strategy:input', 'Edit a numeric setting', settingOptions)),
    row(
      button(`Trail ${strat.trailing_enabled ? 'on' : 'off'}`, 'stratcfg:trailing_enabled'),
      button(`Fee ${strat.require_fee_claim ? 'on' : 'off'}`, 'stratcfg:require_fee_claim'),
      button(`LLM ${strat.use_llm ? 'on' : 'off'}`, 'stratcfg:use_llm'),
      button(`Partial ${strat.partial_tp ? 'on' : 'off'}`, 'stratcfg:partial_tp'),
    ),
    row(button('Back', 'menu:main')),
  ];
}

export function candidateComponents(candidateId, decision = null) {
  const verdict = String(decision?.verdict || '').toUpperCase();
  if (verdict && verdict !== 'BUY') {
    return [
      row(button(`Skipped: ${verdict}`.slice(0, 80), 'noop', ButtonStyle.Secondary, true)),
      row(button('View Candidate', `cand:${candidateId}`), button('Ignore', `ign:${candidateId}`, ButtonStyle.Danger)),
      row(button('Positions', 'menu:positions')),
    ];
  }
  if (verdict === 'BUY') {
    return [
      row(button('LLM BUY selected', 'noop', ButtonStyle.Success, true)),
      row(button('View Candidate', `cand:${candidateId}`), button('Positions', 'menu:positions')),
      row(button('Set TP/SL', `tpsl:c:${candidateId}`), button('Ignore', `ign:${candidateId}`, ButtonStyle.Danger)),
    ];
  }
  return [
    row(button('View Candidate', `cand:${candidateId}`), button('Dry Buy', `buy:${candidateId}`, ButtonStyle.Success)),
    row(button('Set TP/SL', `tpsl:c:${candidateId}`), button('Ignore', `ign:${candidateId}`, ButtonStyle.Danger)),
    row(button('Positions', 'menu:positions')),
  ];
}

export function batchRevealComponents(batchId, rows, decision, triggerCandidateId = null) {
  const selectedId = Number(decision.selected_candidate_id || 0);
  const triggerId = Number(triggerCandidateId || 0);
  return [
    ...(selectedId ? [row(button('Reveal Pick', `cand:${selectedId}`, ButtonStyle.Primary))] : []),
    row(button('Reveal Batch', `batch:${batchId}`)),
    ...(triggerId && triggerId !== selectedId ? [row(button('Reveal Trigger', `cand:${triggerId}`))] : []),
    row(button('Positions', 'menu:positions')),
  ];
}

export function positionComponents(positionId) {
  return [
    row(button('Sell', `sell:${positionId}`, ButtonStyle.Danger), button('Refresh', `pos:${positionId}`, ButtonStyle.Primary)),
    row(button('TP +25%', `tp:${positionId}:25`), button('TP +50%', `tp:${positionId}:50`)),
    row(button('SL -15%', `sl:${positionId}:-15`), button('SL -25%', `sl:${positionId}:-25`)),
    row(button('Trail On/Off', `trail:${positionId}`)),
  ];
}

export function intentComponents(intentId) {
  return [
    row(
      button('Confirm Buy', `intent:${intentId}:confirm`, ButtonStyle.Success),
      button('Reject', `intent:${intentId}:reject`, ButtonStyle.Danger),
    ),
    row(button('Positions', 'menu:positions')),
  ];
}

export function tpSlComponents() {
  return [
    row(button('Default TP +25%', 'set:default_tp_percent:25'), button('Default TP +50%', 'set:default_tp_percent:50')),
    row(button('Default SL -15%', 'set:default_sl_percent:-15'), button('Default SL -25%', 'set:default_sl_percent:-25')),
    row(button('Trail On', 'set:default_trailing_enabled:true'), button('Trail Off', 'set:default_trailing_enabled:false')),
    row(button('Back', 'menu:main')),
  ];
}

export function batchCandidateComponents(rows) {
  const buttons = rows.slice(0, 10).map((item, index) => button(
    `${index + 1}. ${item.candidate.token?.symbol || short(item.candidate.token?.mint || '')}`.slice(0, 80),
    `cand:${item.id}`,
  ));
  const result = [];
  for (let index = 0; index < buttons.length; index += 5) result.push(row(...buttons.slice(index, index + 5)));
  result.push(row(button('Positions', 'menu:positions')));
  return result.slice(0, 5);
}
