import { defineAgent } from "eve";
import { resilientModel } from "./lib/resilient-model";

export default defineAgent({
  model: resilientModel(process.env.SHOEBOX_MODEL ?? "openai/gpt-6-luna-fast"),
  // The wrapped model is outside eve's AI Gateway catalog lookup; this is gpt-6-luna-fast's window.
  modelContextWindowTokens: Number(process.env.SHOEBOX_CONTEXT_WINDOW ?? 1_050_000),
  reasoning: "high",
});
