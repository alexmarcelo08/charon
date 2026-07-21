import { once } from 'node:events';
import { Client, Events, GatewayIntentBits, MessageFlags } from 'discord.js';
import {
  DISCORD_ALLOWED_USER_IDS,
  DISCORD_BOT_TOKEN,
  DISCORD_CHANNEL_ID,
  DISCORD_GUILD_ID,
} from '../config.js';
import { messagePayload, splitDiscordText } from './text.js';

export const client = new Client({ intents: [GatewayIntentBits.Guilds] });

let loginPromise;
let channelPromise;

export function startDiscordClient() {
  if (!loginPromise) {
    loginPromise = (async () => {
      const ready = once(client, Events.ClientReady);
      await client.login(DISCORD_BOT_TOKEN);
      if (!client.isReady()) await ready;
      return client;
    })();
  }
  return loginPromise;
}

export async function registerDiscordCommands(commands) {
  await startDiscordClient();
  if (DISCORD_GUILD_ID) {
    const guild = await client.guilds.fetch(DISCORD_GUILD_ID);
    await guild.commands.set(commands);
    return `guild ${guild.name}`;
  }
  await client.application.commands.set(commands);
  return 'global';
}

export async function configuredChannel() {
  await startDiscordClient();
  if (!channelPromise) {
    channelPromise = client.channels.fetch(DISCORD_CHANNEL_ID).then(channel => {
      if (!channel?.isTextBased() || typeof channel.send !== 'function') {
        throw new Error(`DISCORD_CHANNEL_ID ${DISCORD_CHANNEL_ID} is not a sendable text channel.`);
      }
      return channel;
    });
  }
  return channelPromise;
}

export function interactionAuthorizationError(interaction) {
  const inConfiguredChannel = interaction.channelId === DISCORD_CHANNEL_ID
    || interaction.channel?.parentId === DISCORD_CHANNEL_ID;
  if (!inConfiguredChannel) return 'Use Charon in the configured Discord channel.';
  if (DISCORD_GUILD_ID && interaction.guildId !== DISCORD_GUILD_ID) {
    return 'This Discord server is not configured for Charon.';
  }
  if (DISCORD_ALLOWED_USER_IDS.length && !DISCORD_ALLOWED_USER_IDS.includes(interaction.user.id)) {
    return 'You are not authorized to control Charon.';
  }
  return null;
}

export async function rejectUnauthorizedInteraction(interaction, text) {
  const payload = {
    ...messagePayload(text),
    flags: MessageFlags.Ephemeral,
  };
  if (interaction.deferred || interaction.replied) return interaction.followUp(payload);
  return interaction.reply(payload);
}

export async function sendConfiguredMessage(text, components = []) {
  const channel = await configuredChannel();
  const chunks = splitDiscordText(text);
  let sent;
  for (let index = 0; index < chunks.length; index += 1) {
    const isLast = index === chunks.length - 1;
    sent = await channel.send(messagePayload(chunks[index], isLast ? components : []));
  }
  return sent;
}

export async function respondToInteraction(interaction, text, components = [], options = {}) {
  const { followUp = false, ephemeral = false } = options;
  const chunks = splitDiscordText(text);
  let sent;

  for (let index = 0; index < chunks.length; index += 1) {
    const isFirst = index === 0;
    const isLast = index === chunks.length - 1;
    const payload = messagePayload(chunks[index], isLast ? components : []);
    if (ephemeral) payload.flags = MessageFlags.Ephemeral;

    if (isFirst && !followUp) {
      if (interaction.deferred || interaction.replied) {
        sent = await interaction.editReply(payload);
      } else if (interaction.isMessageComponent() || interaction.isModalSubmit()) {
        sent = await interaction.update(payload);
      } else {
        sent = await interaction.reply(payload);
      }
    } else {
      sent = await interaction.followUp(payload);
    }
  }
  return sent;
}

export function sendInteractionNotice(interaction, text) {
  if (interaction.deferred || interaction.replied) {
    return respondToInteraction(interaction, text, [], { followUp: true, ephemeral: true });
  }
  return rejectUnauthorizedInteraction(interaction, text);
}
