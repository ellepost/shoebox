import { defineChannel, GET, POST } from "eve/channels";
import { loadState, resetState, storageBackend } from "../lib/store";
import { renderMemo, renderQuerySheet, renderStatusPage } from "../lib/report";

function authorized(request: Request): boolean {
  const secret = process.env.RESET_DEMO_SECRET;
  if (!secret) return false;
  const header = request.headers.get("authorization") ?? "";
  return header === `Bearer ${secret}`;
}

const publicState = async () => {
  const s = await loadState();
  return {
    name: s.name,
    fiscalYearEnd: s.fiscalYearEnd,
    items: s.items.map(({ id, type, description, status, note }) => ({ id, type, description, status, note })),
    decisions: s.decisions.map(({ id, item_id, question, suggested_treatment, status, note, created_at, resolved_at }) => ({ id, item_id, question, suggested_treatment, status, note, created_at, resolved_at })),
    events: s.events.slice(-40).reverse(),
    outreachStartedAt: s.outreachStartedAt,
    storage: storageBackend(),
  };
};

export default defineChannel({
  routes: [
    GET("/eve/v1/shoebox/status", async () => new Response(renderStatusPage(), { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } })),
    GET("/status", async () => new Response(renderStatusPage(), { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } })),
    GET("/eve/v1/shoebox/state.json", async () => Response.json(await publicState(), { headers: { "cache-control": "no-store" } })),
    GET("/eve/v1/shoebox/query-sheet.csv", async () =>
      new Response(renderQuerySheet(await loadState()), { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": 'attachment; filename="brightwater-query-sheet.csv"' } }),
    ),
    GET("/eve/v1/shoebox/memo.md", async () => new Response(renderMemo(await loadState()), { headers: { "content-type": "text/markdown; charset=utf-8" } })),
    POST("/eve/v1/shoebox/reset-demo", async (request) => {
      if (!authorized(request)) return Response.json({ error: "unauthorized" }, { status: 401 });
      const s = await resetState();
      return Response.json({ ok: true, items: s.items.length });
    }),
    POST("/api/reset-demo", async (request) => {
      if (!authorized(request)) return Response.json({ error: "unauthorized" }, { status: 401 });
      const s = await resetState();
      return Response.json({ ok: true, items: s.items.length });
    }),
  ],
});
