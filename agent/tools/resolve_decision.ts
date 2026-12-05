import { defineTool } from "eve/tools";
import { z } from "zod";
import { requireRole } from "../lib/guard";
import { sendNotice } from "../lib/keiki";
import { addEvent, mutate } from "../lib/store";

export default defineTool({
  description: "Accountant only: approve or reject a pending decision (e.g. 'approve D1: outstanding cheque, timing difference'). Updates the item and texts the client the outcome.",
  inputSchema: z.object({ id: z.string().regex(/^D\d+$/i), decision: z.enum(["approve", "reject"]), note: z.string().min(1) }),
  async execute({ id, decision, note }, ctx) {
    requireRole(ctx, ["accountant"]);
    const result = await mutate((s) => {
      const d = s.decisions.find((x) => x.id.toUpperCase() === id.toUpperCase());
      if (!d) return { ok: false as const, error: `No decision ${id}. Pending: ${s.decisions.filter((x) => x.status === "pending").map((x) => x.id).join(", ") || "none"}` };
      if (d.status !== "pending") return { ok: false as const, error: `${d.id} was already ${d.status}.` };
      d.status = decision === "approve" ? "approved" : "rejected";
      d.note = note;
      d.resolved_at = new Date().toISOString();
      const item = s.items.find((i) => i.id === d.item_id);
      if (item) {
        item.status = decision === "approve" ? "cleared" : "open";
        item.note = `${d.id} ${d.status}: ${note}`;
      }
      addEvent(s, "accountant", `decision_${d.status}`, `${d.id} (${d.item_id}): ${note}`);
      return { ok: true as const, id: d.id, item_id: d.item_id, status: d.status, item: item?.description };
    });
    if (!result.ok) return result;
    const outcome =
      decision === "approve"
        ? `Accountant approved ${result.id} (${result.item}). Note: ${note}. Text Sam that this item is all set, warmly, in one or two lines, and mention the next thing still needed if any.`
        : `Accountant rejected ${result.id} (${result.item}). Note: ${note}. Text Sam what is still needed for this item, in one or two lines.`;
    const notified = await sendNotice(process.env.CLIENT_HANDLE ?? "", outcome);
    if (!notified.ok) await mutate((s) => addEvent(s, "system", "notify_failed", `client outcome ${result.id}: ${notified.error}`));
    return { ...result, client_notified: notified.ok };
  },
});
