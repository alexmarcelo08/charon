import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

process.env.DB_PATH = ':memory:';
process.env.DISCORD_BOT_TOKEN = 'test-token';
process.env.DISCORD_CHANNEL_ID = '123456789012345678';
process.env.SOLANA_RPC_URL = 'http://127.0.0.1:8899';
process.env.SOLANA_WS_URL = 'ws://127.0.0.1:8900';
process.env.GMGN_ENABLED = 'false';

const { db, initDb } = await import('../src/db/connection.js');
const { escapeMarkdown } = await import('../src/format.js');
const { splitDiscordText } = await import('../src/discord/text.js');
const { slashCommands } = await import('../src/discord/commands.js');
const components = await import('../src/discord/components.js');
const { startCharon } = await import('../src/app.js');
const { rejectIntent } = await import('../src/execution/router.js');
const require = createRequire(import.meta.url);
const pm2Config = require('../ecosystem.config.cjs');

initDb();

test('loads the complete Discord application module graph', () => {
  assert.equal(typeof startCharon, 'function');
});

test('PM2 runs one non-watching Charon process', () => {
  assert.equal(pm2Config.apps.length, 1);
  assert.equal(pm2Config.apps[0].name, 'charon');
  assert.equal(pm2Config.apps[0].instances, 1);
  assert.equal(pm2Config.apps[0].exec_mode, 'fork');
  assert.equal(pm2Config.apps[0].watch, false);
  assert.equal(pm2Config.apps[0].autorestart, true);
});

test('registers every migrated Discord slash command', () => {
  assert.deepEqual(
    slashCommands.map(command => command.name).sort(),
    [
      'candidate', 'filters', 'learn', 'lessons', 'menu', 'pnl', 'positions',
      'setfilter', 'strategy', 'stratset', 'walletadd', 'walletremove', 'wallets',
    ],
  );
});

test('stores Discord message snowflakes without numeric precision loss', () => {
  const column = db.prepare('PRAGMA table_info(alerts)').all().find(item => item.name === 'discord_message_id');
  assert.equal(column?.type, 'TEXT');
});

test('a trade intent can only be rejected once', async () => {
  const result = db.prepare(`
    INSERT INTO trade_intents (
      candidate_id, mint, mode, status, created_at_ms, updated_at_ms,
      side, size_sol, confidence, reason, llm_decision_id, payload_json
    ) VALUES (1, 'mint', 'confirm', 'pending_confirmation', 1, 1, 'buy', 0.1, 100, 'test', NULL, '{}')
  `).run();
  const edits = [];
  const interaction = {
    deferred: true,
    replied: false,
    editReply: async payload => { edits.push(payload); return payload; },
    followUp: async payload => payload,
  };
  await rejectIntent(interaction, Number(result.lastInsertRowid));
  await rejectIntent(interaction, Number(result.lastInsertRowid));
  assert.equal(db.prepare('SELECT status FROM trade_intents WHERE id = ?').get(result.lastInsertRowid).status, 'rejected');
  assert.match(edits.at(-1).content, /Pending intent not found/);
});

test('Discord component layouts stay inside platform limits', () => {
  const candidateRows = Array.from({ length: 10 }, (_, index) => ({
    id: index + 1,
    candidate: { token: { symbol: `T${index + 1}`, mint: `mint${index + 1}` } },
  }));
  const layouts = [
    components.menuComponents(),
    components.filtersComponents(),
    components.agentComponents(),
    components.navComponents(),
    components.strategyComponents(),
    components.candidateComponents(1),
    components.batchRevealComponents(1, candidateRows, { selected_candidate_id: 1 }, 2),
    components.positionComponents(1),
    components.intentComponents(1),
    components.tpSlComponents(),
    components.batchCandidateComponents(candidateRows),
  ];

  for (const layout of layouts) {
    assert.ok(layout.length <= 5, `too many action rows: ${layout.length}`);
    for (const actionRow of layout) {
      const data = actionRow.toJSON();
      assert.ok(data.components.length <= 5, `too many row components: ${data.components.length}`);
      for (const component of data.components) {
        if (component.custom_id) assert.ok(component.custom_id.length <= 100);
        if (component.options) assert.ok(component.options.length <= 25);
      }
    }
  }
});

test('long Discord messages are split without losing content', () => {
  const source = Array.from({ length: 200 }, (_, index) => `line-${index}`).join('\n');
  const chunks = splitDiscordText(source, 100);
  assert.ok(chunks.length > 1);
  assert.ok(chunks.every(chunk => chunk.length <= 100));
  assert.equal(chunks.join('\n'), source);
});

test('user-controlled Markdown and mentions are escaped', () => {
  const escaped = escapeMarkdown('**buy** @everyone');
  assert.match(escaped, /\\\*\\\*buy\\\*\\\*/);
  assert.ok(!escaped.includes('@everyone'));
});
