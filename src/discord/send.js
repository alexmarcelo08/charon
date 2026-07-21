import { now, json } from '../utils.js';
import { db } from '../db/connection.js';
import { escapeMarkdown, fmtPct, fmtSol } from '../format.js';
import { numSetting } from '../db/settings.js';
import { batchById } from '../db/decisions.js';
import { respondToInteraction, sendConfiguredMessage } from './client.js';
import {
  batchCandidateComponents,
  batchRevealComponents,
  candidateComponents,
  intentComponents,
  positionComponents,
} from './components.js';
import {
  batchRevealSummary,
  candidateSummary,
  compactCandidateLine,
  formatPosition,
} from './format.js';

export function sendDiscord(text, components = []) {
  return sendConfiguredMessage(text, components);
}

export function sendInteraction(interaction, text, components = [], options = {}) {
  return respondToInteraction(interaction, text, components, options);
}

export async function sendCandidateAlert(candidateId, candidate, decision) {
  const sent = await sendDiscord(candidateSummary(candidate, decision), candidateComponents(candidateId, decision));
  db.prepare(`
    INSERT INTO alerts (candidate_id, mint, kind, sent_at_ms, discord_message_id, payload_json)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(candidateId, candidate.token.mint, 'candidate', now(), sent.id, json({ candidate, decision }));
}

export async function sendBatchReveal(batchId, rows, decision, triggerCandidateId) {
  const sent = await sendDiscord(
    batchRevealSummary(batchId, rows, decision, triggerCandidateId),
    batchRevealComponents(batchId, rows, decision, triggerCandidateId),
  );
  db.prepare(`
    INSERT INTO alerts (candidate_id, mint, kind, sent_at_ms, discord_message_id, payload_json)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(
    triggerCandidateId || null,
    decision.selected_mint || rows.find(row => row.id === Number(triggerCandidateId))?.candidate?.token?.mint || 'batch',
    'batch_reveal',
    now(),
    sent.id,
    json({ batchId, candidateIds: rows.map(row => row.id), decision, triggerCandidateId }),
  );
}

export async function sendBatch(interaction, batchId) {
  const batch = batchById(batchId);
  if (!batch) return sendInteraction(interaction, 'Batch not found.');
  const lines = [
    '🧭 **Screening Batch**',
    '',
    `Batch: **#${batchId}** · Decision: **${escapeMarkdown(batch.verdict)}** ${fmtPct(batch.confidence)}`,
    batch.reason ? `Reason: ${escapeMarkdown(String(batch.reason).slice(0, 500))}` : null,
    '',
    ...batch.rows.map((row, index) => compactCandidateLine(row, index + 1)),
  ];
  return sendInteraction(
    interaction,
    lines.filter(value => value !== null).join('\n'),
    batchCandidateComponents(batch.rows),
  );
}

export async function sendPositionOpen(positionId) {
  const position = db.prepare('SELECT * FROM dry_run_positions WHERE id = ?').get(positionId);
  const label = position?.execution_mode === 'live' ? 'Live buy executed' : 'Dry-run buy stored';
  if (position) await sendDiscord(`✅ **${label}**\n\n${formatPosition(position)}`, positionComponents(positionId));
}

export async function sendPositionExit(position) {
  const label = position?.execution_mode === 'live' ? 'Live exit' : 'Dry-run exit';
  await sendDiscord(`🏁 **${label}: ${escapeMarkdown(position.exitReason)}**\n\n${formatPosition({ ...position, status: 'closed' })}`);
}

export async function sendTradeIntent(intentId, candidate, decision) {
  await sendDiscord([
    '🧾 **Trade intent awaiting confirmation**',
    '',
    candidateSummary(candidate, decision),
    '',
    `Size: **${fmtSol(numSetting('dry_run_buy_sol', 0.1))} SOL**`,
    'Execution: confirmation required before signing.',
  ].join('\n'), intentComponents(intentId));
}
