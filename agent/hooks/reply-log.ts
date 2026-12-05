import { defineHook } from "eve/hooks";

/** Log each text part with its phase so a doubled iMessage reply can be traced to the parts Keiki was sent. */
export default defineHook({
  events: {
    async "content.completed"(event, ctx) {
      if (event.data.kind !== "text") return;
      const text = String(event.data.value ?? "").replace(/\s+/g, " ");
      console.log(
        `[shoebox] text phase=${event.data.phase} session=${ctx.session.id} run=${event.data.runId} part=${event.data.partId} len=${text.length} "${text.slice(0, 80)}"`,
      );
    },
  },
});
