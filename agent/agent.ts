import { defineAgent } from "eve";
import { resilientModel } from "./lib/resilient-model";

export default defineAgent({
  model: resilientModel(process.env.SHOEBOX_MODEL ?? "openai/gpt-6-luna-fast"),
  reasoning: "high",
});
