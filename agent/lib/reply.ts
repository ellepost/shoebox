const normalize = (t: string) => t.replace(/\s+/g, " ").trim().toLowerCase();

/** True when `text` repeats a reply the model already wrote earlier in this turn (after the last user message). */
export function repeatsEarlierReply(prompt: any[], text: string): boolean {
  const want = normalize(text);
  if (!want) return false;
  let lastUser = -1;
  prompt.forEach((m, i) => {
    if (m?.role === "user") lastUser = i;
  });
  return prompt.slice(lastUser + 1).some(
    (m) =>
      m?.role === "assistant" &&
      Array.isArray(m.content) &&
      m.content.some((p: any) => p?.type === "text" && normalize(p.text ?? "") && normalize(p.text).includes(want)),
  );
}
