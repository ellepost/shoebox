import { defineTool } from "eve/tools";
import { z } from "zod";
import { requireRole } from "../lib/guard";
import { sendNotice } from "../lib/keiki";
import { addEvent, mutate } from "../lib/store";

export default defineTool({
  description:
    "Escalate a judgment call to the accountant (balance mismatch, related party, personal vs business, capital vs expense, anything uncertain, or a tool failure). Creates a short decision id like D1, marks the item needs_review and texts the accountant.",
  inputSchema: z.object({
    item_id: z.string(),
    question: z.string().describe("One-line question for the accountant"),
    suggested_treatment: z.string(),
    evidence: z.string().describe("Short summary of what the document/client showed"),
  }),
  async execute({ item_id, question, suggested_treatment, evidence }, ctx) {
    requireRole(ctx, ["client", "accountant"]);
    const decision = await mutate((s) => {
      const existing = s.decisions.find((d) => d.item_id === item_id && d.status === "pending");
      if (existing) return { ...existing, duplicate: true };
      const d = {
        id: `D${s.nextDecision++}`,
        item_id,
        question,
        suggested_treatment,
        evidence,
        status: "pending" as const,
        note: null,
        created_at: new Date().toISOString(),
        resolved_at: null,
      };
      s.decisions.push(d);
      const item = s.items.find((i) => i.id === item_id);
      if (item) item.status = "needs_review";
      addEvent(s, "agent", "decision_requested", `${d.id} (${item_id}): ${question}`);
      return { ...d, duplicate: false };
    });
    let notified: { ok: boolean; error?: string } = { ok: true };
    if (!decision.duplicate) {
      notified = await sendNotice(
        process.env.ACCOUNTANT_HANDLE ?? "",
        `Shoebox decision ${decision.id} for Brightwater (${item_id}): ${question} Evidence: ${evidence}. Suggested: ${suggested_treatment}. Text the accountant this in 2-3 short lines and end by asking, in plain words, whether to accept it and clear the item (yes) or send it back to Sam for more (no, saying what is needed).`,
      );
      if (!notified.ok) await mutate((s) => addEvent(s, "system", "notify_failed", `${decision.id}: ${notified.error}`));
    }
    return {
      decision_id: decision.id,
      accountant_notified: notified.ok,
      next: "Tell the client it's with the accountant and what happens next. Do not clear this item.",
    };
  },
});
