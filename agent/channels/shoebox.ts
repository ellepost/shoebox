import { defineChannel, GET, POST } from "eve/channels";
import { loadState, resetState, storageBackend } from "../lib/store";
import { rememberTurnAttachments, type TurnAttachment } from "../lib/keiki";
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

/**
 * Keiki dispatches here first: verify the request, keep the turn's attachment list (the eve channel only
 * hands the model the text), then pass the untouched request on to the Keiki eve channel.
 */
async function captureDispatch(request: Request): Promise<Response> {
  const rawBody = await request.text();
  const { verifyKeikiDispatch, KeikiSignatureError } = await import("@onkeiki/channels");
  let v: any;
  try {
    v = await verifyKeikiDispatch({ rawBody, headers: request.headers }, { turnKeys: {}, requireTurnToken: true });
  } catch (e) {
    if (e instanceof KeikiSignatureError) {
      return Response.json({ error: e.code }, { status: e.code === "malformed_payload" ? 400 : 401 });
    }
    console.log(`[shoebox] dispatch capture skipped: ${String(e).slice(0, 120)}`);
  }
  try {
    const turn = v?.kind === "turn" ? v.turn : v?.kind === "arrival" ? v.arrival : null;
    if (turn) console.log(`[shoebox] dispatch kind=${v.kind} turn=${turn.turnId} conversation=${turn.conversationId}`);
    const atts: TurnAttachment[] = (turn?.messages ?? []).flatMap((m: any) => m?.attachments ?? []);
    if (turn && atts.length) {
      await rememberTurnAttachments(turn.turnId, atts.map(({ id, filename, mimeType, url, expiresAt }) => ({ id, filename, mimeType, url, expiresAt })));
      console.log(`[shoebox] turn ${turn.turnId} attachments=${atts.map((a) => a.id).join(",")}`);
    }
  } catch (e) {
    console.log(`[shoebox] attachment capture failed: ${String(e).slice(0, 120)}`);
  }
  const headers = new Headers(request.headers);
  for (const h of ["content-length", "host", "transfer-encoding", "connection", "keep-alive", "upgrade", "expect"]) headers.delete(h);
  const res = await fetch(new URL("/keiki/v1/dispatch", process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : request.url), { method: "POST", headers, body: rawBody });
  console.log(`[shoebox] dispatch forwarded status=${res.status}`);
  return new Response(await res.text(), { status: res.status, headers: { "content-type": res.headers.get("content-type") ?? "application/json" } });
}

export default defineChannel({
  routes: [
    POST("/shoebox/keiki/dispatch", captureDispatch),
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
