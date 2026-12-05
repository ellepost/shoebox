import { defineTool } from "eve/tools";
import { z } from "zod";
import { requireRole } from "../lib/guard";
import { sendNotice } from "../lib/keiki";
import { addEvent, mutate } from "../lib/store";

export default defineTool({
  description:
    "Accountant only: approve or reject a pending decision. Accepts plain replies ('yes', 'approve', 'ok go with that', 'no, ask for the bank letter'). id may be omitted when exactly one decision is pending; note may be omitted (approving then accepts the suggested treatment). Updates the item and texts the client the outcome.",
  inputSchema: z.object({
    id: z.string().regex(/^D\d+$/i).optional().describe("Decision id like D1; omit if the accountant didn't name one"),
    decision: z.enum(["approve", "reject"]),
    note: z.string().optional().describe("The accountant's reason in their words, if any"),
  }),
  async execute({ id, decision, note: rawNote }, ctx) {
    requireRole(ctx, ["accountant"]);
    const result = await mutate((s) => {
      const pending = s.decisions.filter((x) => x.status === "pending");
      let d;
      if (id) {
        d = s.decisions.find((x) => x.id.toUpperCase() === id.toUpperCase());
        if (!d) return { ok: false as const, error: `No decision ${id}. Pending: ${pending.map((x) => x.id).join(", ") || "none"}` };
        if (d.status !== "pending") return { ok: false as const, error: `${d.id} was already ${d.status}.` };
      } else if (pending.length === 1) {
        d = pending[0];
      } else if (pending.length === 0) {
        return { ok: false as const, error: "Nothing is waiting on a decision right now." };
      } else {
        return {
          ok: false as const,
          error: `More than one decision is waiting; ask which one in plain words: ${pending.map((x) => `${x.id} (${x.question})`).join("; ")}`,
        };
      }
      const note = rawNote?.trim() || (decision === "approve" ? `Approved as suggested: ${d.suggested_treatment}` : "Rejected by the accountant");
      d.status = decision === "approve" ? "approved" : "rejected";
      d.note = note;
      d.resolved_at = new Date().toISOString();
      const item = s.items.find((i) => i.id === d.item_id);
      if (item) {
        item.status = decision === "approve" ? "cleared" : "open";
        item.note = `${d.id} ${d.status}: ${note}`;
      }
      addEvent(s, "accountant", `decision_${d.status}`, `${d.id} (${d.item_id}): ${note}`);
      return { ok: true as const, id: d.id, item_id: d.item_id, status: d.status, item: item?.description, note };
    });
    if (!result.ok) return result;
    const { note } = result;
    const outcome =
      decision === "approve"
        ? `Accountant approved ${result.id} (${result.item}). Note: ${note}. Text Sam that this item is all set, warmly, in one or two lines, and mention the next thing still needed if any.`
        : `Accountant rejected ${result.id} (${result.item}). Note: ${note}. Text Sam what is still needed for this item, in one or two lines.`;
    const notified = await sendNotice(process.env.CLIENT_HANDLE ?? "", outcome);
    if (!notified.ok) await mutate((s) => addEvent(s, "system", "notify_failed", `client outcome ${result.id}: ${notified.error}`));
    return { ...result, client_notified: notified.ok };
  },
});
