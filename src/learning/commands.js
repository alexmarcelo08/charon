import { formatWindow, parseWindowMs } from '../utils.js';
import { escapeMarkdown } from '../format.js';
import { db } from '../db/connection.js';
import { sendInteraction } from '../discord/send.js';
import { summarizeLearningWindow } from './summary.js';
import { generateLessons, storeLearningRun } from './lessons.js';
import { learningReportText } from './report.js';

export async function runLearning(interaction, windowArg = '12h') {
  const windowMs = parseWindowMs(windowArg);
  await sendInteraction(interaction, `Learning from the last ${formatWindow(windowMs)}...`);
  const summary = summarizeLearningWindow(windowMs);
  const { lessons, raw } = await generateLessons(summary);
  const runId = storeLearningRun(windowMs, summary, lessons, raw);
  return sendInteraction(interaction, learningReportText(runId, summary, lessons));
}

export async function sendLessons(interaction) {
  const rows = db.prepare(`
    SELECT id, created_at_ms, lesson
    FROM learning_lessons
    WHERE status = 'active'
    ORDER BY id DESC
    LIMIT 10
  `).all();
  const text = rows.length
    ? rows.map((row, index) => `${index + 1}. ${escapeMarkdown(row.lesson)}`).join('\n')
    : 'No active lessons yet. Run /learn 12h after some dry-run exits.';
  return sendInteraction(interaction, `🧠 **Active Lessons**\n\n${text}`);
}
