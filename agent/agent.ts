import { defineAgent } from "eve";

export default defineAgent({
  model: process.env.SHOEBOX_MODEL ?? "openai/gpt-6-luna-fast",
  reasoning: "high",
});
