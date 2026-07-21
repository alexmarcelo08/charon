import {
  accountLink,
  escapeMarkdown,
  fmtPct,
  fmtSol,
  fmtUsd,
  gmgnLink,
  short,
  txLink,
} from '../format.js';

function link(label, url) {
  return `[${escapeMarkdown(label)}](<${url}>)`;
}

export function formatRecipients(shareholders) {
  if (!shareholders?.length) return '';
  return `${shareholders.slice(0, 5).map((holder, index) => {
    const pct = holder.bps != null ? ` (${fmtPct(holder.bps / 100)})` : '';
    const labelText = shareholders.length > 1 ? `Recipient ${index + 1}` : 'Recipient';
    return `${labelText}: ${link(short(holder.pubkey), accountLink(holder.pubkey))}${pct}`;
  }).join('\n')}\n`;
}

export function signalLabel(signals = {}) {
  return [
    signals.hasFeeClaim ? 'fees' : null,
    signals.hasGraduated ? 'graduated' : null,
    signals.hasTrending ? 'trending' : null,
  ].filter(Boolean).join(' + ') || signals.route || 'unknown';
}

export function candidateSummary(candidate, decision = null) {
  const chartWindow = candidate.chart?.windows?.find(row => row.label === 'ath_context_24h_5m' && row.available)
    || candidate.chart?.windows?.find(row => row.label === 'recent_24h_5m' && row.available);
  const route = candidate.signals?.label || signalLabel(candidate.signals);
  const lines = [
    '🛶 **Charon Candidate**',
    '',
    `Signal: **${escapeMarkdown(route)}**`,
    candidate.token.name || candidate.token.symbol
      ? `Name: **${escapeMarkdown(candidate.token.name || candidate.token.symbol)}${candidate.token.symbol && candidate.token.name ? ` (${escapeMarkdown(candidate.token.symbol)})` : ''}**`
      : null,
    `Token: ${link(short(candidate.token.mint), gmgnLink(candidate.token.mint))}`,
    `\`${escapeMarkdown(candidate.token.mint)}\``,
    [
      `Mcap: ${fmtUsd(candidate.metrics.marketCapUsd)}`,
      `Liq: ${fmtUsd(candidate.metrics.liquidityUsd)}`,
      `Fees: ${fmtSol(candidate.metrics.gmgnTotalFeesSol)} SOL`,
      `Grad vol: ${fmtUsd(candidate.metrics.graduatedVolumeUsd)}`,
    ].join(' · '),
    [
      `Holders: ${candidate.metrics.holderCount || '?'}`,
      `Top20: ${fmtPct(candidate.holders.top20Percent)}`,
      `Max holder: ${fmtPct(candidate.holders.maxHolderPercent)}`,
      `Saved wallets: ${candidate.savedWalletExposure.holderCount}/${candidate.savedWalletExposure.checked}`,
    ].join(' · '),
    candidate.trending ? [
      `Trending: #${candidate.trending.rank || '?'}/${escapeMarkdown(candidate.trending.interval || '')}`,
      `Vol: ${fmtUsd(candidate.metrics.trendingVolumeUsd)}`,
      `Swaps: ${candidate.metrics.trendingSwaps || 0}`,
      `Hot: ${candidate.metrics.trendingHotLevel || 0}`,
      `Smart: ${candidate.metrics.trendingSmartDegenCount || 0}`,
    ].join(' · ') : null,
    chartWindow ? [
      `ATH ctx: ${fmtPct(chartWindow.belowHighPercent)} from 24h high`,
      `Range low: ${fmtPct(chartWindow.aboveLowPercent)}`,
      `Top risk: ${candidate.chart.topBlastRisk ? 'yes' : 'no'}`,
    ].join(' · ') : null,
    candidate.twitterNarrative?.metrics ? [
      `Tweet: ${candidate.twitterNarrative.metrics.likes} likes`,
      `${candidate.twitterNarrative.metrics.retweets} RT`,
      `${candidate.twitterNarrative.metrics.replies} replies`,
      `${candidate.twitterNarrative.metrics.quotes} quotes`,
    ].join(' · ') : null,
    candidate.feeClaim ? `Fee claim: **${fmtSol(candidate.feeClaim.distributedSol)} SOL**` : null,
    candidate.twitterNarrative?.text ? `Narrative: ${escapeMarkdown(candidate.twitterNarrative.text.slice(0, 220))}` : null,
    decision ? `LLM: **${escapeMarkdown(decision.verdict)}** ${fmtPct(decision.confidence)} — ${escapeMarkdown(decision.reason || '')}` : null,
    candidate.filters.passed ? null : `Filtered: ${escapeMarkdown(candidate.filters.failures.join('; '))}`,
  ];
  return lines.filter(Boolean).join('\n');
}

export function compactCandidateLine(row, index = null) {
  const candidate = row.candidate;
  const prefix = index == null ? '' : `${index}. `;
  const name = candidate.token?.symbol || candidate.token?.name || short(candidate.token?.mint || '');
  const signal = candidate.signals?.label || signalLabel(candidate.signals);
  return [
    `${prefix}**${escapeMarkdown(name)}**`,
    link(short(candidate.token.mint), gmgnLink(candidate.token.mint)),
    escapeMarkdown(signal),
    `mcap ${fmtUsd(candidate.metrics?.marketCapUsd)}`,
    `liq ${fmtUsd(candidate.metrics?.liquidityUsd)}`,
    candidate.feeClaim ? `fee ${fmtSol(candidate.feeClaim.distributedSol)} SOL` : null,
  ].filter(Boolean).join(' · ');
}

export function batchRevealSummary(batchId, rows, decision, triggerCandidateId = null) {
  const selected = rows.find(row => row.id === Number(decision.selected_candidate_id));
  const trigger = rows.find(row => row.id === Number(triggerCandidateId));
  return [
    '🧭 **Charon Screening**',
    '',
    `Batch: **#${batchId}** · Screened: **${rows.length}**`,
    trigger ? `Trigger: ${compactCandidateLine(trigger)}` : null,
    selected ? `Pick: ${compactCandidateLine(selected)}` : 'Pick: **none**',
    `Decision: **${escapeMarkdown(decision.verdict || 'WATCH')}** ${fmtPct(decision.confidence || 0)}`,
    decision.reason ? `Reason: ${escapeMarkdown(String(decision.reason).slice(0, 420))}` : null,
  ].filter(Boolean).join('\n');
}

export function formatPosition(position) {
  const pnl = position.pnl_percent != null
    ? Number(position.pnl_percent)
    : position.entry_mcap && position.high_water_mcap
      ? (Number(position.high_water_mcap) / Number(position.entry_mcap) - 1) * 100
      : 0;
  return [
    `📍 **${escapeMarkdown(position.symbol || short(position.mint))}** #${position.id}`,
    `Token: ${link(short(position.mint), gmgnLink(position.mint))}`,
    `Status: **${escapeMarkdown(position.status)}** · Mode: **${escapeMarkdown(position.execution_mode || 'dry_run')}** · Strategy: **${escapeMarkdown(position.strategy_id || 'sniper')}**`,
    position.entry_signature ? `Entry TX: ${link(short(position.entry_signature), txLink(position.entry_signature))}` : null,
    `Entry mcap: ${fmtUsd(position.entry_mcap)} · High: ${fmtUsd(position.high_water_mcap)}`,
    `Size: ${fmtSol(position.size_sol)} SOL · PnL: ${fmtPct(pnl)}`,
    `TP: ${fmtPct(position.tp_percent)} · SL: ${fmtPct(position.sl_percent)} · Trail: ${position.trailing_enabled ? fmtPct(position.trailing_percent) : 'off'}`,
    position.exit_reason ? `Exit: ${escapeMarkdown(position.exit_reason)} at ${fmtUsd(position.exit_mcap)} (${fmtPct(position.pnl_percent)})` : null,
    position.exit_signature ? `Exit TX: ${link(short(position.exit_signature), txLink(position.exit_signature))}` : null,
  ].filter(Boolean).join('\n');
}

export function compactDecisionCandidate(row) {
  if (!row) return null;
  const c = row.candidate;
  return {
    candidateId: row.id,
    mint: c.token?.mint,
    route: c.signals?.route,
    signals: c.signals,
    token: c.token,
    metrics: c.metrics,
    feeClaim: c.feeClaim,
    trending: c.trending,
    jupiterAsset: c.jupiterAsset ? {
      liquidity: c.jupiterAsset.liquidity,
      mcap: c.jupiterAsset.mcap,
      fdv: c.jupiterAsset.fdv,
      usdPrice: c.jupiterAsset.usdPrice,
      fees: c.jupiterAsset.fees,
      holderCount: c.jupiterAsset.holderCount,
      audit: c.jupiterAsset.audit,
      stats1h: c.jupiterAsset.stats1h,
      stats24h: c.jupiterAsset.stats24h,
    } : null,
    holders: {
      count: c.holders?.count,
      top20Percent: c.holders?.top20Percent,
      maxHolderPercent: c.holders?.maxHolderPercent,
      top20: c.holders?.top20,
    },
    chart: c.chart,
    savedWalletExposure: c.savedWalletExposure,
    twitterNarrative: c.twitterNarrative,
    filters: c.filters,
    createdAtMs: c.createdAtMs,
  };
}
