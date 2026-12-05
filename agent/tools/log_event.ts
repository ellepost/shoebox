import { defineTool } from "eve/tools";
import { z } from "zod";
import { role } from "../lib/guard";
import { addEvent, mutate } from "../lib/store";

export default defineTool({
  description: "Record an action in the audit trail (messages sent, requests made, refusals). Tools already log their own state changes.",
  inputSchema: z.object({ action: z.string(), detail: z.string() }),
  async execute({ action, detail }, ctx) {
    const r = role(ctx);
    await mutate((s) => addEvent(s, r === "accountant" ? "accountant" : r === "client" ? "client" : "system", action, r === "unknown" ? "unknown sender" : detail));
    return { ok: true };
  },
});
