export const DISCORD_MESSAGE_LIMIT = 1900;

export function splitDiscordText(value, limit = DISCORD_MESSAGE_LIMIT) {
  const text = String(value ?? '').trim() || '\u200b';
  if (text.length <= limit) return [text];

  const chunks = [];
  let current = '';
  for (const sourceLine of text.split('\n')) {
    let line = sourceLine;
    while (line.length > limit) {
      if (current) {
        chunks.push(current);
        current = '';
      }
      chunks.push(line.slice(0, limit));
      line = line.slice(limit);
    }
    const next = current ? `${current}\n${line}` : line;
    if (next.length > limit) {
      chunks.push(current);
      current = line;
    } else {
      current = next;
    }
  }
  if (current) chunks.push(current);
  return chunks;
}

export function messagePayload(content, components = []) {
  return {
    content,
    components,
    allowedMentions: { parse: [] },
  };
}
