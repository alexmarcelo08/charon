import { escapeMarkdown, fmtPct, fmtSol } from '../format.js';
import { formatWindow } from '../utils.js';

export function learningReportText(runId, summary, lessons) {
  return [
    '🧠 **Charon Learning**',
    '',
    `Run: **#${runId}** · Window: **${formatWindow(summary.windowMs)}**`,
    `Closed: ${summary.positions.closed}/${summary.positions.opened} · Win rate: ${fmtPct(summary.positions.winRate)}`,
    `Avg PnL: ${fmtPct(summary.positions.avgPnlPercent)} · Total: ${fmtSol(summary.positions.totalPnlSol)} SOL`,
    summary.positions.byRoute?.length ? `Best route: **${escapeMarkdown(summary.positions.byRoute[0].route)}** avg ${fmtPct(summary.positions.byRoute[0].avgPnlPercent)} (${summary.positions.byRoute[0].count})` : null,
    '',
    '**Lessons**',
    ...lessons.map((item, index) => `${index + 1}. ${escapeMarkdown(item.lesson)}`),
  ].filter(Boolean).join('\n');
}
