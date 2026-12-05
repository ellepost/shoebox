import { defineTool } from "eve/tools";
import { z } from "zod";
import { requireRole } from "../lib/guard";
import { loadState } from "../lib/store";

export default defineTool({
  description: "List the documents and answers still outstanding for a client, with what each must show to clear.",
  inputSchema: z.object({ client: z.string().default("brightwater") }),
  async execute(_input, ctx) {
    const r = requireRole(ctx, ["client", "accountant"]);
    const s = await loadState();
    return {
      client: s.name,
      fiscal_year_end: s.fiscalYearEnd,
      outstanding: s.items
        .filter((i) => i.status !== "cleared")
        .map((i) => ({ id: i.id, type: i.type, description: i.description, status: i.status, ...(r === "accountant" ? { rule: i.verification_rule } : {}) })),
      cleared: s.items.filter((i) => i.status === "cleared").map((i) => i.id),
    };
  },
});
