import { defineTool } from "eve/tools";
import { z } from "zod";
import { requireRole } from "../lib/guard";
import { loadState } from "../lib/store";

export default defineTool({
  description: "Progress summary for a client: counts, items by status, pending decisions (accountant sees decision detail).",
  inputSchema: z.object({ client: z.string().default("brightwater") }),
  async execute(_input, ctx) {
    const r = requireRole(ctx, ["client", "accountant"]);
    const s = await loadState();
    const by = (st: string) => s.items.filter((i) => i.status === st);
    const base = {
      client: s.name,
      fiscal_year_end: s.fiscalYearEnd,
      cleared: by("cleared").length,
      total: s.items.length,
      needs_review: by("needs_review").map((i) => i.id),
      open: by("open").map((i) => i.id),
    };
    if (r !== "accountant") return base;
    const pending = s.decisions.filter((d) => d.status === "pending");
    const host = process.env.SHOEBOX_PUBLIC_URL ?? (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "");
    return {
      ...base,
      pending_decisions: pending.map((d) => ({ id: d.id, item: d.item_id, question: d.question, suggested: d.suggested_treatment })),
      resolved_decisions: s.decisions.filter((d) => d.status !== "pending").map((d) => `${d.id} ${d.status}: ${d.note}`),
      complete: by("cleared").length === s.items.length,
      status_page: host ? `${host}/status` : "/status",
      query_sheet_csv: host ? `${host}/eve/v1/shoebox/query-sheet.csv` : "/eve/v1/shoebox/query-sheet.csv",
      memo: host ? `${host}/eve/v1/shoebox/memo.md` : "/eve/v1/shoebox/memo.md",
    };
  },
});
