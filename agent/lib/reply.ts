const normalize = (t: string) => t.replace(/\s+/g, " ").trim().toLowerCase();

/** "X X" (the same message written twice in one part) becomes "X". Anything else is returned unchanged. */
export function collapseRepeat(text: string): string {
  for (const sep of [/\n\s*\n/, /\n/]) {
    const parts = text.trim().split(sep);
    if (parts.length < 2 || parts.length % 2) continue;
    const half = parts.length / 2;
    const a = parts.slice(0, half).join(sep.source.length > 2 ? "\n\n" : "\n");
    if (normalize(a) === normalize(parts.slice(half).join("\n"))) return a;
  }
  return text;
}

export function replyDeduper() {
  const seen = new Set<string>();
  return (text: string): string | null => {
    const out = collapseRepeat(text);
    const key = normalize(out);
    if (key && seen.has(key)) return null;
    if (key) seen.add(key);
    return out;
  };
}
