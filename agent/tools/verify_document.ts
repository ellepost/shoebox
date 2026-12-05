import { defineTool } from "eve/tools";
import { z } from "zod";
import { JUDGMENT_TYPES, requireRole } from "../lib/guard";
import { addEvent, mutate } from "../lib/store";
import { verify } from "../lib/verify";
import { extractedSchema } from "../lib/vision";

export default defineTool({
  description:
    "Check extracted document fields against the books for one open item. Returns pass, mismatch (expected/actual/difference), wrong_period, wrong_document, or unreadable, plus whether accountant judgment is still required.",
  inputSchema: z.object({ item_id: z.string(), extracted: extractedSchema }),
  async execute({ item_id, extracted }, ctx) {
    requireRole(ctx, ["client", "accountant"]);
    return mutate((s) => {
      const item = s.items.find((i) => i.id === item_id);
      if (!item) return { error: `No item ${item_id}. Valid ids: ${s.items.map((i) => i.id).join(", ")}` };
      const verdict = verify(item, extracted as any);
      (item as any).last_verification = { at: new Date().toISOString(), verdict, extracted };
      const needsJudgment = verdict.result === "mismatch" || (verdict.result === "pass" && JUDGMENT_TYPES.has(item.type));
      addEvent(s, "agent", "verified", `${item_id}: ${verdict.result} — ${verdict.summary}`);
      return {
        item_id,
        ...verdict,
        accountant_decision_required: needsJudgment,
        next:
          verdict.result === "pass" && !needsJudgment
            ? "Call update_item(status=cleared) and thank the client."
            : verdict.result === "pass"
              ? "Document checks out, but the treatment needs the accountant: call request_accountant_decision."
              : verdict.result === "mismatch"
                ? "Do not clear. Call request_accountant_decision with the difference, then tell the client it's with the accountant."
                : "Tell the client exactly what is needed instead (one request).",
      };
    });
  },
});
