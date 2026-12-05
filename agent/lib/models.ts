import { gateway } from "ai";
import { google } from "@ai-sdk/google";

// With GOOGLE_GENERATIVE_AI_API_KEY set, "google/..." ids go straight to Gemini (free tier, no Vercel card);
// everything else routes through the Vercel AI Gateway.
export const directGemini = Boolean(process.env.GOOGLE_GENERATIVE_AI_API_KEY);

export const defaultChatModel = directGemini ? "google/gemini-2.5-flash" : "openai/gpt-6-luna-fast";

export function languageModel(id: string) {
  if (directGemini && id.startsWith("google/")) return google(id.slice("google/".length));
  return gateway(id);
}
