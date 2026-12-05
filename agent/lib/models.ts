import { gateway } from "ai";
import { google } from "@ai-sdk/google";

// With GOOGLE_GENERATIVE_AI_API_KEY set, "google/..." ids go straight to Gemini (free tier, no Vercel card);
// everything else routes through the Vercel AI Gateway.
export const directGemini = Boolean(process.env.GOOGLE_GENERATIVE_AI_API_KEY);

// Flash-Lite first: the free tier gives each model its own small daily quota, so we fall through the list.
export const defaultChatModel = directGemini ? "google/gemini-3.5-flash-lite" : "openai/gpt-6-luna-fast";

export const fallbackModels: string[] = directGemini
  ? (process.env.SHOEBOX_FALLBACK_MODELS ??
      "google/gemini-3.5-flash-lite,google/gemini-3.1-flash-lite,google/gemini-3-flash-preview,google/gemini-3.5-flash,google/gemini-3.8-flash")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
  : [];

export function languageModel(id: string) {
  if (directGemini && id.startsWith("google/")) return google(id.slice("google/".length));
  return gateway(id);
}
