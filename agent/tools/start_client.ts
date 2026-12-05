import { defineTool } from "eve/tools";
import { z } from "zod";
import { requireRole } from "../lib/guard";
import { sendNotice } from "../lib/keiki";
import { addEvent, loadState, mutate } from "../lib/store";

export default defineTool({
  description: "Accountant only ('start Brightwater'): begin outreach by texting the client what is still needed.",
  inputSchema: z.object({ client: z.string() }),
  async execute({ client }, ctx) {
    requireRole(ctx, ["accountant"]);
    const s = await loadState();
    if (!s.name.toLowerCase().includes(client.toLowerCase().trim())) return { ok: false, error: `Unknown client "${client}". Known: ${s.name}` };
    const open = s.items.filter((i) => i.status !== "cleared");
    const first = open.find((i) => i.type === "bank_statement") ?? open[0];
    const r = await sendNotice(
      process.env.CLIENT_HANDLE ?? "",
      `The accountant started year-end document collection for ${s.name} (FYE ${s.fiscalYearEnd}). Text Sam a warm hello from the firm, say ${open.length} things are still needed, and ask for just the first one: ${first?.description}. Say they can snap a photo or send the PDF here.`,
    );
    await mutate((st) => {
      st.outreachStartedAt = new Date().toISOString();
      addEvent(st, "accountant", "outreach_started", r.ok ? `${open.length} items requested` : `notify failed: ${r.error}`);
    });
    return { ok: r.ok, items_outstanding: open.length, error: r.error };
  },
});
