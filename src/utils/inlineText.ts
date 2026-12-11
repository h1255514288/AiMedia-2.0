/** A deliberately small Markdown subset shared by the editor and HTML export. */
export function escapeInlineText(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function safeLink(value: string): string | null {
  try {
    const url = new URL(value);
    return ['http:', 'https:', 'mailto:'].includes(url.protocol) && !url.username && !url.password
      ? escapeInlineText(url.href)
      : null;
  } catch {
    return null;
  }
}

/** Raw HTML is always escaped; code spans are opaque and links allow only web/mail URLs. */
export function renderInlineText(value: string, depth = 0): string {
  const plain = (text: string) => escapeInlineText(text).replace(/\r?\n/g, '<br>');
  if (depth > 3) return plain(value);
  const tokens = /`([^`\n]+)`|\[([^\]\n]+)\]\(([^\s)]+)\)|\*\*([^\n]+?)\*\*|__([^\n]+?)__|(?<!\*)\*([^*\n]+)\*(?!\*)/g;
  let result = '';
  let cursor = 0;
  for (const match of value.matchAll(tokens)) {
    result += plain(value.slice(cursor, match.index));
    if (match[1] !== undefined) {
      result += `<code style="font-family:Consolas,monospace;font-size:0.9em;background:rgba(127,127,127,0.12);border-radius:4px;padding:2px 4px;">${escapeInlineText(match[1])}</code>`;
    } else if (match[2] !== undefined) {
      const href = safeLink(match[3]);
      result += href
        ? `<a href="${href}" style="color:inherit;text-decoration:underline;text-underline-offset:3px;">${renderInlineText(match[2], depth + 1)}</a>`
        : escapeInlineText(match[0]);
    } else if (match[4] !== undefined || match[5] !== undefined) {
      result += `<strong style="font-weight:700;">${renderInlineText(match[4] ?? match[5], depth + 1)}</strong>`;
    } else {
      result += `<em style="font-style:italic;">${renderInlineText(match[6], depth + 1)}</em>`;
    }
    cursor = match.index! + match[0].length;
  }
  return result + plain(value.slice(cursor));
}
