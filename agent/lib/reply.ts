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

/** Assistant text already written this turn (after the last user message); Keiki has sent each of these. */
export function sentThisTurn(prompt: Array<{ role: string; content: unknown }>): string[] {
  const out: string[] = [];
  for (let i = prompt.length - 1; i >= 0 && prompt[i].role !== "user"; i--) {
    const m = prompt[i];
    if (m.role !== "assistant") continue;
    const parts = typeof m.content === "string" ? [{ type: "text", text: m.content }] : (m.content as any[]);
    for (const p of parts) if (p?.type === "text" && p.text) out.unshift(p.text);
  }
  return out;
}

export function replyDeduper(alreadySent: string[] = []) {
  const seen = new Set<string>(alreadySent.map((t) => normalize(collapseRepeat(t))).filter(Boolean));
  return (text: string): string | null => {
    const out = collapseRepeat(text);
    const key = normalize(out);
    if (key && seen.has(key)) return null;
    if (key) seen.add(key);
    return out;
  };
}
