import { defineAgent } from "eve";
import { defaultChatModel, directGemini } from "./lib/models";
import { resilientModel } from "./lib/resilient-model";

export default defineAgent({
  model: resilientModel(process.env.SHOEBOX_MODEL || defaultChatModel),
  // A wrapped model is outside eve's AI Gateway catalog lookup, so the window is stated: Gemini Flash(-Lite) vs gpt-6-luna-fast.
  modelContextWindowTokens: Number(process.env.SHOEBOX_CONTEXT_WINDOW ?? (directGemini ? 1_048_576 : 1_050_000)),
  reasoning: "high",
});
