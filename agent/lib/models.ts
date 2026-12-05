import { gateway } from "ai";
import { google } from "@ai-sdk/google";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";

// With GOOGLE_GENERATIVE_AI_API_KEY set, "google/..." ids go straight to Gemini (free tier, no Vercel card);
// everything else routes through the Vercel AI Gateway.
export const directGemini = Boolean(process.env.GOOGLE_GENERATIVE_AI_API_KEY);

// With MOONSHOT_API_KEY set, chat and tool calls run on Kimi; Gemini (free tier) only reads documents.
export const kimi = Boolean(process.env.MOONSHOT_API_KEY);

const geminiModels = (process.env.SHOEBOX_FALLBACK_MODELS ??
  "google/gemini-3.5-flash-lite,google/gemini-3.1-flash-lite,google/gemini-3-flash-preview,google/gemini-3.5-flash,google/gemini-3.8-flash")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);
const kimiModels = ["moonshot/kimi-k3.1-pro-highspeed", "moonshot/kimi-k3"];

// Flash-Lite first: the free tier gives each model its own small daily quota, so we fall through the list.
export const defaultVisionModel = directGemini ? geminiModels[0] : "openai/gpt-6-luna-fast";
export const defaultChatModel = kimi ? kimiModels[0] : defaultVisionModel;

/** Models to fall through after `primaryId`: Kimi then Gemini for chat, Gemini only for vision (Kimi can't read PDFs). */
export function fallbacksFor(primaryId: string): string[] {
  const gemini = directGemini ? geminiModels : [];
  return primaryId.startsWith("moonshot/") ? [...kimiModels, ...gemini] : gemini;
}

const moonshot = createOpenAICompatible({
  name: "moonshot",
  baseURL: process.env.MOONSHOT_BASE_URL ?? "https://api.moonshot.ai/v1",
  apiKey: process.env.MOONSHOT_API_KEY,
});

export function languageModel(id: string) {
  if (directGemini && id.startsWith("google/")) return google(id.slice("google/".length));
  if (id.startsWith("moonshot/")) return moonshot.chatModel(id.slice("moonshot/".length));
  return gateway(id);
}
