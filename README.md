# Shoebox

**Accountants spend weeks chasing clients for documents. Shoebox just texts them, checks what they send against the books, and only bothers the accountant when it actually needs judgment.**

> Demo video: _coming soon_

Shoebox is an iMessage agent built on [eve](https://eve.dev) and [Keiki](https://onkeiki.com), deployed on Vercel. The client (Sam at the fictional Brightwater Ltd) texts photos, screenshots and PDFs. Shoebox reads each one with a vision model, checks the type, period, account and totals against the trial balance in code, clears what matches, and texts the accountant a short decision (`D1`, `D2`, …) for anything that needs a human. The accountant replies `approve D1: outstanding cheque, timing difference` and Sam hears back. A live `/status` page shows it all.

## How it works

```
 Sam (iMessage)          Accountant (iMessage)
      │  photo/PDF/text          │  start / status / approve D1: … / reject D1: …
      ▼                          ▼
 ┌──────────────────── Keiki (push mode) ─────────────────────┐
 │  signed keiki.turn  ──►  POST /keiki/v1/dispatch            │
 └────────────────────────────┬───────────────────────────────┘
                              ▼
 ┌──────────────────── eve agent on Vercel ───────────────────┐
 │ agent/instructions.md   tone + roles + commands            │
 │ agent/skills/document-collection/SKILL.md  firm procedure  │
 │ agent/tools/*.ts        one typed tool per file            │
 │   analyze_document ─► AI Gateway vision model (extract)    │
 │   verify_document  ─► deterministic checks vs the books    │
 │   request_accountant_decision / resolve_decision (D1…)     │
 │ agent/lib/roles.ts      sender handle → client/accountant  │
 │ agent/lib/store.ts      durable state (Upstash Redis)      │
 │ agent/channels/shoebox.ts  /status, CSV, memo, reset       │
 │ agent/schedules/nudge.ts   weekday reminder                │
 └───────┬───────────────────────────────┬────────────────────┘
         ▼                               ▼
  Keiki notice API (proactive      /status page (read-only,
  texts to Sam / accountant)        refreshes every 3s)
```

### Why eve
- **Tools are files.** Each capability is one typed file in `agent/tools/` with a zod schema: `get_open_items`, `analyze_document`, `verify_document`, `update_item`, `request_accountant_decision`, `resolve_decision`, `status_summary`, `log_event`, `start_client`.
- **Durable decisions.** Items, decisions and the audit trail live in Redis (`agent/lib/store.ts`), not in memory, so they survive serverless cold starts and are shared between Sam's conversation and the accountant's. eve's own `defineState` is per-session, which is why it isn't used for cross-conversation data.
- **Editable Markdown skill.** The firm's procedure (what each document must show, when to escalate, wording) is plain Markdown in `agent/skills/document-collection/SKILL.md`. Change it without touching code.
- **Schedules.** `agent/schedules/nudge.ts` sends a weekday-morning reminder for the next outstanding item once outreach has started.

## Human approval

Shoebox never clears these without the accountant: balance or total mismatches, related-party payments, personal vs business, capital vs expense, and anything uncertain. This is enforced in code, not just in the prompt:

- `update_item(status=cleared)` is refused unless the item has a passing verification and is not a judgment item, or the accountant approved a decision for it.
- `resolve_decision` and `start_client` check the sender's handle against `ACCOUNTANT_HANDLE`. A client typing "approve D1" gets refused.
- Roles come only from the transport identity (`CLIENT_HANDLE` / `ACCOUNTANT_HANDLE`, normalized for E.164 phones and Apple ID emails). Unknown senders get a polite refusal and no data. Raw sender handles are logged for debugging.

Eve's built-in approval prompts are not bridged to Keiki, so approvals are plain texts:

| Accountant texts | What happens |
| --- | --- |
| `start Brightwater` | Shoebox texts Sam hello and asks for the first missing item |
| `status` | Progress, pending decisions, `/status` link; query sheet + memo links when complete |
| `approve D1: <note>` (or just "yes", "approved, it's the cheque", "no, ask for the bank letter") | Item cleared, Sam texted the outcome, `/status` updates |
| `reject D1: <note>` | Item reopened, Sam told what is still needed |

## Error handling

| Situation | What Shoebox does |
| --- | --- |
| Blurry/cropped photo | Asks for a retake: flat, well lit, all four corners |
| Wrong period (e.g. 2024 NOA) | Says exactly which year it got and which one it needs |
| Wrong document / wrong account | Names what it got and what is needed |
| Total doesn't match the books | Tells Sam it's with the accountant, creates a decision with expected/actual/difference |
| Download, model or tool failure | Retries once, then tells Sam honestly and flags it for the accountant |
| Agent model call fails (gateway billing, auth, bad model) | `agent/lib/resilient-model.ts` wraps the model so a non-retryable failure becomes an honest reply to the sender; transient errors still retry |
| Expired attachment link | Asks Sam to resend |
| Unknown sender | Polite refusal, no data |
| Non-accountant approves/rejects | Refused in code |

## Demo script

1. Accountant: `start Brightwater` → Sam gets a hello asking for the October bank statement (or Sam asks "what do you still need?").
2. Sam sends `demo/bank-statement-oct-2026.pdf` → closing $47,875.32 vs books $48,215.32 → "passed to your accountant"; accountant gets **D1**.
3. Accountant: `status` → sees D1. `approve D1: outstanding cheque, timing difference` → Sam hears it's all set; `/status` turns green.
4. Sam sends `demo/equipment-invoice.png` → $4,200.00 + GST matches; capital vs expense goes to the accountant as **D2**.
5. Sam sends `demo/blurry-photo.png` → retake request.
6. Sam sends `demo/noa-2024.png` → "that's 2024, I need the year ended Oct 31, 2025".
7. Sam: "J. Chen is my wife, she does our bookkeeping" → related-party decision **D3**.
8. Sam sends `demo/payroll-summary-fy2026.pdf` and `demo/gst-return-fy2026.pdf` → both clear automatically.
9. Accountant: `status` → summary, plus the query sheet CSV and file memo.

All data is fictional (`agent/lib/data/brightwater.json`, `demo/`). Regenerate the demo files with `npm run demo-files`.

## Setup

Requires Node 24+.

```bash
npm install
cp .env.example .env.local   # fill in handles and keys
npm test                     # verification + role logic
npm run dev                  # eve dev server
```

### Environment variables

| Variable | Purpose |
| --- | --- |
| `CLIENT_HANDLE`, `ACCOUNTANT_HANDLE` | iMessage handles (E.164 or Apple ID email) |
| `KEIKI_API_KEY`, `KEIKI_AGENT_ID` | Keiki developer API, for proactive texts |
| `KEIKI_BASE_URL` | Optional, defaults to `https://onkeiki.com` |
| `KEIKI_SIGNING_SECRET` | Optional per-agent signing secret (default: Ed25519 platform signature) |
| `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` | Durable state (`KV_REST_API_*` also accepted). Falls back to a local file |
| `GOOGLE_GENERATIVE_AI_API_KEY` | Optional. When set, `google/*` models call Gemini directly (free tier, no Vercel card) and the agent defaults to `google/gemini-3.5-flash-lite`, falling through `SHOEBOX_FALLBACK_MODELS` when a model's free daily quota (about 20 requests) runs out |
| `MOONSHOT_API_KEY` | Optional. When set, chat and tool calls run on Kimi (`moonshot/kimi-k3.1-pro-highspeed`, falling back to `kimi-k3`, then Gemini); document vision stays on Gemini, since Kimi's chat API doesn't take PDFs inline |
| `SHOEBOX_MODEL`, `SHOEBOX_VISION_MODEL` | Model ids (`provider/model`); non-Google ids route through Vercel AI Gateway |
| `RESET_DEMO_SECRET` | Bearer token for `POST /api/reset-demo` |
| `SHOEBOX_PUBLIC_URL` | Base URL used in accountant links |

### Deploy to Vercel

```bash
npx eve link --non-interactive --project shoebox
npx eve deploy --non-interactive --yes
```

Add an Upstash Redis store from the Vercel Marketplace (it injects the REST env vars), set the variables above, and point the Keiki agent at push mode with `dispatchUrl` = `https://<your-app>/shoebox/keiki/dispatch`. That route verifies the turn, keeps its attachment list (ids, filenames, signed links) so `analyze_document` can find a file even when the model passes only its filename, then hands the request to the Keiki channel at `/keiki/v1/dispatch` unchanged. The AI Gateway authenticates through the project's OIDC token on Vercel.

### Reset between takes

```bash
npm run reset-demo                       # local state
curl -X POST https://<your-app>/api/reset-demo -H "Authorization: Bearer $RESET_DEMO_SECRET"
```

## Not verified in docs / workarounds used

- **Turn URL for attachments.** Keiki's eve extension passes the turn token and MCP URL on the session's auth, but not the turn URL. The model only sees `attachment_id`, so `analyze_document` derives `{origin}/api/v1/turns/{turnId}` from the MCP URL's origin and fetches `GET {turnUrl}/attachments/{id}` with the turn token. Signed URLs also work.
- **Proactive texts and outcomes** use Keiki's developer `notice` API. A notice starts a turn in that contact's conversation, so the agent there writes the actual text. The Apple ID email form of the notice body (`email`/`handle`) is a guess; the docs only show `phone`.
- **Approvals by text**, not eve approval prompts, since those are not bridged to Keiki.
- **`/status` outside `/eve/v1/`.** eve serves non-`/eve/v1` routes on a standalone server; `/eve/v1/shoebox/status` is the always-forwarded alias.
- **Durable storage.** Redis REST via `fetch` with a simple `SET NX` lock; no SDK.

## License

MIT
