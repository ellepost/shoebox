import { createHash } from "node:crypto";
import { defineHook } from "eve/hooks";

/** Log each text part's phase and a content hash (never the text) so a doubled iMessage reply can be traced to the parts Keiki was sent. */
export default defineHook({
  events: {
    async "content.completed"(event, ctx) {
      if (event.data.kind !== "text") return;
      const text = String(event.data.value ?? "").replace(/\s+/g, " ").trim();
      const hash = createHash("sha256").update(text).digest("hex").slice(0, 12);
      console.log(
        `[shoebox] text phase=${event.data.phase} session=${ctx.session.id} run=${event.data.runId} part=${event.data.partId} len=${text.length} sha=${hash}`,
      );
    },
  },
});
