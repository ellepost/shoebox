import { defineSchedule } from "eve/schedules";
import { sendNotice } from "../lib/keiki";
import { addEvent, loadState, mutate } from "../lib/store";

/** Weekday-morning nudge: once outreach has started, remind the client of the next outstanding item. */
export default defineSchedule({
  cron: "0 10 * * 1-5",
  timezone: "America/Vancouver",
  async run({ waitUntil }) {
    waitUntil(
      (async () => {
        const s = await loadState();
        const next = s.items.find((i) => i.status === "open");
        if (!s.outreachStartedAt || !next || process.env.SHOEBOX_NUDGES === "off") return;
        const r = await sendNotice(
          process.env.CLIENT_HANDLE ?? "",
          `Friendly scheduled nudge: ${s.items.filter((i) => i.status === "open").length} items are still open for ${s.name}. Text Sam one short, warm reminder asking only for: ${next.description}.`,
        );
        await mutate((st) => addEvent(st, "system", "nudge", r.ok ? `asked for ${next.id}` : `failed: ${r.error}`));
      })(),
    );
  },
});
