import { defineHook } from "eve/hooks";
import { turnCredentials } from "../lib/keiki";
import { addEvent, mutate } from "../lib/store";

const FALLBACK =
  "Sorry, I hit a technical problem and couldn't finish that. Nothing was changed on your file. I've flagged it for your accountant, and you can try again in a few minutes.";

// The Keiki channel settles the Keiki turn on turn.settled, before hooks run, so the
// fallback has to go out on the failed model.settled while the turn is still open.
export default defineHook({
  events: {
    async "model.settled"(event, ctx) {
      if (event.data.outcome === "completed" || !event.data.error) return;
      const { code, message } = event.data.error;
      console.error("[shoebox] model call failed", { code, message, runId: event.data.runId });
      let delivered = false;
      const creds = turnCredentials(ctx);
      if (creds) {
        try {
          const res = await fetch(`${creds.turnUrl}/messages`, {
            method: "POST",
            headers: { Authorization: `Bearer ${creds.token}`, "Content-Type": "application/json" },
            body: JSON.stringify({ text: FALLBACK, idempotencyKey: `model-failure-${event.data.runId}` }),
            signal: AbortSignal.timeout(10_000),
          });
          delivered = res.ok;
          if (!res.ok) console.error("[shoebox] fallback reply failed", res.status);
        } catch (err) {
          console.error("[shoebox] fallback reply failed", err);
        }
      }
      try {
        await mutate((s) =>
          addEvent(s, "system", "model_failure", `${code}: ${message.slice(0, 160)}${delivered ? " (sender told)" : " (sender not reached)"}`),
        );
      } catch (err) {
        console.error("[shoebox] could not log model failure", err);
      }
    },
  },
});
