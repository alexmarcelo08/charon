import { ActionRowBuilder, MessageFlags, ModalBuilder, TextInputBuilder, TextInputStyle } from 'discord.js';
import { parseNumericInput } from '../utils.js';
import { activeStrategy, strategyById, updateStrategyConfig } from '../db/settings.js';
import { respondToInteraction, sendInteractionNotice } from './client.js';
import { strategyComponents, strategyMenuText, strategyNumericLabels } from './components.js';

const STRATEGY_VALUE_INPUT_ID = 'strategy-value';

export async function showStrategyInputModal(interaction, key) {
  const label = strategyNumericLabels[key];
  if (!label) return sendInteractionNotice(interaction, 'Unknown strategy setting.');
  const strategy = activeStrategy();
  const input = new TextInputBuilder()
    .setCustomId(STRATEGY_VALUE_INPUT_ID)
    .setLabel(label.slice(0, 45))
    .setStyle(TextInputStyle.Short)
    .setRequired(true)
    .setPlaceholder('Examples: 5, 50000, 100k, 1.5m, -40, off')
    .setValue(String(strategy[key] ?? ''));
  const modal = new ModalBuilder()
    .setCustomId(`strategy:modal:${strategy.id}:${key}`)
    .setTitle(`Edit ${strategy.name}`.slice(0, 45))
    .addComponents(new ActionRowBuilder().addComponents(input));
  return interaction.showModal(modal);
}

export async function handleStrategyModal(interaction) {
  const [, kind, strategyId, key] = interaction.customId.split(':');
  if (kind !== 'modal' || !strategyNumericLabels[key]) return false;
  const strategy = strategyById(strategyId);
  if (!strategy) {
    await interaction.reply({ content: 'Strategy no longer exists.', flags: MessageFlags.Ephemeral });
    return true;
  }
  const raw = interaction.fields.getTextInputValue(STRATEGY_VALUE_INPUT_ID);
  const value = parseNumericInput(raw);
  if (value == null || !Number.isFinite(value)) {
    await interaction.reply({
      content: 'Invalid number. Use 5, 50000, 100k, 1.5m, -40, or off.',
      flags: MessageFlags.Ephemeral,
    });
    return true;
  }
  await interaction.deferUpdate();
  const next = { ...strategy, [key]: value };
  delete next.id;
  delete next.name;
  delete next.enabled;
  updateStrategyConfig(strategy.id, next);
  await respondToInteraction(interaction, strategyMenuText(), strategyComponents());
  return true;
}
