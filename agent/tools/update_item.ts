import { defineTool } from "eve/tools";
import { z } from "zod";
import { JUDGMENT_TYPES, requireRole } from "../lib/guard";
import { addEvent, mutate } from "../lib/store";

export default defineTool({
  description:
    "Set an item's status (open, needs_review, cleared) with a note and evidence. Clearing is only allowed after a passing verify_document for non-judgment items, or after the accountant approved a decision.",
  inputSchema: z.object({
    item_id: z.string(),
    status: z.enum(["open", "needs_review", "cleared"]),
    note: z.string(),
    evidence: z.string().optional(),
  }),
  async execute({ item_id, status, note, evidence }, ctx) {
    const r = requireRole(ctx, ["client", "accountant"]);
    return mutate((s) => {
      const item = s.items.find((i) => i.id === item_id);
      if (!item) return { ok: false, error: `No item ${item_id}` };
      if (status === "cleared") {
        const v = (item as any).last_verification?.verdict;
        const approved = s.decisions.some((d) => d.item_id === item_id && d.status === "approved");
        const verifiedOk = v?.result === "pass" && !JUDGMENT_TYPES.has(item.type);
        if (!approved && !verifiedOk && r !== "accountant") {
          addEvent(s, "system", "clear_blocked", `${item_id}: no passing verification or approval`);
          return { ok: false, error: "BLOCKED: this item needs a passing verification or accountant approval before it can be cleared." };
        }
      }
      item.status = status;
      item.note = note;
      if (evidence) item.evidence = evidence;
      addEvent(s, r === "accountant" ? "accountant" : "agent", `item_${status}`, `${item_id}: ${note}`);
      return { ok: true, item_id, status };
    });
  },
});
