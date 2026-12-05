const normalize = (t: string) => t.replace(/\s+/g, " ").trim().toLowerCase();

/** "X X" (the same message written twice in one part) becomes "X". Anything else is returned unchanged. */
export function collapseRepeat(text: string): string {
  const paras = text.trim().split(/\n\s*\n/);
  if (paras.length % 2 === 0) {
    const half = paras.length / 2;
    const a = paras.slice(0, half).join("\n\n");
    if (normalize(a) === normalize(paras.slice(half).join("\n\n"))) return a;
  }
  return text;
}

/** Tracks the reply texts of one model response so an exact repeat can be dropped. */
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
