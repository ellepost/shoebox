import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

interface AuthAttrs {
  keikiAgentId?: string;
  keikiTurnId?: string;
  keikiTurnToken?: string;
  keikiMcpUrl?: string;
}

function attrs(ctx: unknown): AuthAttrs {
  return ((ctx as any)?.session?.auth?.current?.attributes ?? {}) as AuthAttrs;
}

function keikiOrigin(ctx?: unknown): string {
  if (process.env.KEIKI_BASE_URL) return process.env.KEIKI_BASE_URL.replace(/\/$/, "");
  const mcp = ctx ? attrs(ctx).keikiMcpUrl : undefined;
  if (mcp) return new URL(mcp).origin;
  return "https://onkeiki.com";
}

/** Turn URL is `{origin}/api/v1/turns/{turnId}` (see Keiki external-harness docs). */
export function turnCredentials(ctx: unknown): { turnUrl: string; token: string } | null {
  const a = attrs(ctx);
  if (!a.keikiTurnId || !a.keikiTurnToken) return null;
  return { turnUrl: `${keikiOrigin(ctx)}/api/v1/turns/${a.keikiTurnId}`, token: a.keikiTurnToken };
}

export class AttachmentError extends Error {
  code: "expired" | "download_failed" | "not_found";
  constructor(code: "expired" | "download_failed" | "not_found", message: string) {
    super(message);
    this.code = code;
  }
}

export interface Downloaded {
  bytes: Uint8Array;
  mediaType: string;
  filename: string;
}

const EXT_TYPES: Record<string, string> = { pdf: "application/pdf", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", heic: "image/heic", webp: "image/webp" };
const guessType = (name: string) => EXT_TYPES[name.split(".").pop()?.toLowerCase() ?? ""] ?? "application/octet-stream";

function messageText(m: any): string {
  if (typeof m?.content === "string") return m.content;
  if (Array.isArray(m?.content)) return m.content.map((p: any) => (typeof p?.text === "string" ? p.text : "")).join("\n");
  return "";
}

interface AttachmentNote {
  name: string;
  id: string;
}

/** Keiki's `[Attachment: <name>; attachment_id=att_...; mime=...]` notes, in any field order. */
export function attachmentNotes(text: string): AttachmentNote[] {
  const notes: AttachmentNote[] = [];
  for (const hit of text.matchAll(/\[(?:Attachment|File|Document|Image|Photo)[^:\]]*:\s*([^\]]*)/gi)) {
    const id = (/attachment_id=(att_[A-Za-z0-9_-]+)/.exec(hit[1]) ?? /\b(att_[A-Za-z0-9_-]+)/.exec(hit[1]))?.[1];
    if (id) notes.push({ name: hit[1].split(/[;\n]/)[0].trim(), id });
  }
  if (!notes.length) for (const hit of text.matchAll(/\b(att_[A-Za-z0-9_-]{6,})/g)) notes.push({ name: "", id: hit[1] });
  return notes;
}

/**
 * Models sometimes pass the filename instead of the attachment id. Keiki notes each file in the user
 * message with its id, so map the ref back to that id (latest message with notes first).
 */
export function resolveAttachmentRef(ctx: unknown, ref: string): string {
  if (/^(att_|https?:\/\/|demo\/|file:)/.test(ref)) return ref;
  const messages: any[] = (ctx as any)?.messages ?? [];
  let notes: AttachmentNote[] = [];
  for (const m of [...messages].reverse()) {
    if (m?.role !== "user") continue;
    notes = attachmentNotes(messageText(m));
    if (notes.length) break;
  }
  const want = ref.trim().toLowerCase();
  const byName = notes.find((n) => n.name.toLowerCase() === want) ?? notes.find((n) => n.name.toLowerCase().startsWith(want));
  const resolved = byName?.id ?? notes[notes.length - 1]?.id ?? ref;
  if (resolved === ref) {
    // Shape only, never message text: roles, part types and whether any attachment marker is present.
    const shape = messages.map((m) => `${m?.role}:${Array.isArray(m?.content) ? m.content.map((p: any) => p?.type).join("+") : typeof m?.content}`).join(",");
    const all = messages.map(messageText).join("\n");
    console.log(`[shoebox] attachment ref=${ref} unresolved; messages=${messages.length} [${shape.slice(0, 300)}] hasAtt=${/att_/.test(all)} hasNote=${/\[Attachment/i.test(all)}`);
  }
  return resolved;
}

export interface TurnAttachment {
  id: string;
  filename: string | null;
  mimeType?: string;
  url?: string;
  expiresAt?: string;
}

const turnKey = (turnId: string) => `shoebox:turn:${turnId}:attachments`;

/** Keeps a verified turn's attachment list (ids, names, signed links) for the tools that run during it. */
export async function rememberTurnAttachments(turnId: string, attachments: TurnAttachment[]): Promise<void> {
  if (!attachments.length) return;
  const { kvSet } = await import("./store");
  const prev = await turnAttachments(turnId);
  const merged = [...prev.filter((p) => !attachments.some((a) => a.id === p.id)), ...attachments];
  await kvSet(turnKey(turnId), JSON.stringify(merged), 24 * 3600);
}

export async function turnAttachments(turnId: string): Promise<TurnAttachment[]> {
  const { kvGet } = await import("./store");
  const raw = await kvGet(turnKey(turnId)).catch(() => null);
  return raw ? (JSON.parse(raw) as TurnAttachment[]) : [];
}

/** Picks the attachment a (possibly mangled) filename refers to: exact name, then prefix, then the latest one. */
export function pickAttachment(list: TurnAttachment[], ref: string): TurnAttachment | undefined {
  const want = ref.trim().toLowerCase();
  const name = (a: TurnAttachment) => (a.filename ?? "").toLowerCase();
  return list.find((a) => name(a) === want) ?? list.find((a) => want && name(a).startsWith(want)) ?? list[list.length - 1];
}

/**
 * Resolves what the model passed to something downloadable: the prompt's attachment notes first, then the
 * attachment list captured from the current Keiki turn's dispatch payload.
 */
export async function resolveAttachment(ctx: unknown, ref: string): Promise<string> {
  if (/^(https?:\/\/|demo\/|file:)/.test(ref)) return ref;
  const turnId = attrs(ctx).keikiTurnId;
  const list = turnId ? await turnAttachments(turnId) : [];
  const hit = currentTurnAttachment(list, ref);
  if (list.length) console.log(`[shoebox] attachment ref=${ref} turn-list=${hit ? hit.id : "none"}`);
  return hit?.id ?? resolveAttachmentRef(ctx, ref);
}

/** The current turn's upload wins over older prompt notes; an unmatched `att_` id is left to the notes. */
export function currentTurnAttachment(list: TurnAttachment[], ref: string): TurnAttachment | undefined {
  const exact = [...list].reverse().find((a) => a.id === ref || (a.filename ?? "").toLowerCase() === ref.trim().toLowerCase());
  return exact ?? (ref.startsWith("att_") ? undefined : pickAttachment(list, ref));
}

/** Downloads a Keiki attachment immediately: signed URL, turn-scoped attachment id, or a local demo file in dev. */
export async function downloadAttachment(ctx: unknown, ref: string): Promise<Downloaded> {
  if (/^(demo\/|file:)/.test(ref)) {
    if (process.env.VERCEL || process.env.SHOEBOX_ALLOW_LOCAL_FILES !== "1") throw new AttachmentError("not_found", "Local files are disabled");
    const path = resolve(ref.replace(/^file:\/\//, ""));
    return { bytes: new Uint8Array(await readFile(path)), mediaType: guessType(path), filename: path.split("/").pop()! };
  }
  // Signed links grant access to the file, so they never go into errors, logs or the public activity feed.
  const label = /^https?:\/\//.test(ref) ? "signed link" : ref;
  let url = ref;
  const headers: Record<string, string> = {};
  if (!/^https?:\/\//.test(ref)) {
    const creds = turnCredentials(ctx);
    if (!creds) throw new AttachmentError("expired", "No active Keiki turn to fetch the attachment from");
    url = `${creds.turnUrl}/attachments/${encodeURIComponent(ref)}`;
    headers.Authorization = `Bearer ${creds.token}`;
  }
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(20_000) });
  if (!res.ok) {
    const where = label === ref ? `${new URL(url).host}${new URL(url).pathname}` : new URL(url).host;
    console.log(`[shoebox] attachment ref=${label} fetch=${where} status=${res.status} body=${(await res.text()).slice(0, 200)}`);
  }
  if (res.status === 401 || res.status === 403 || res.status === 410) throw new AttachmentError("expired", `Attachment link expired (${res.status}) for ${label}`);
  if (res.status === 404) throw new AttachmentError("not_found", `Attachment not found: ${label}`);
  if (!res.ok) throw new AttachmentError("download_failed", `Download failed (${res.status}) for ${label}`);
  const bytes = new Uint8Array(await res.arrayBuffer());
  const cd = res.headers.get("content-disposition") ?? "";
  const filename = /filename="?([^";]+)/.exec(cd)?.[1] ?? ref.split("/").pop()!.split("?")[0];
  const ct = res.headers.get("content-type")?.split(";")[0] ?? "";
  return { bytes, mediaType: ct && ct !== "application/octet-stream" ? ct : guessType(filename), filename };
}

/**
 * Proactive message: Keiki's developer notice API starts a turn in that contact's conversation;
 * the agent there sees the notice as platform context and texts the contact.
 */
export async function sendNotice(handle: string, text: string): Promise<{ ok: boolean; error?: string }> {
  const key = process.env.KEIKI_API_KEY;
  const agentId = process.env.KEIKI_AGENT_ID;
  if (!key || !agentId || !handle) return { ok: false, error: "Keiki notice not configured (KEIKI_API_KEY / KEIKI_AGENT_ID / handle)" };
  const body = handle.includes("@") ? { text, email: handle, handle } : { text, phone: handle };
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(`${keikiOrigin()}/api/v1/developer/agents/${agentId}/notice`, {
        method: "POST",
        headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(15_000),
      });
      if (res.ok) return { ok: true };
      const err = `notice ${res.status}: ${(await res.text()).slice(0, 200)}`;
      if (res.status < 500) return { ok: false, error: err };
      if (attempt === 1) return { ok: false, error: err };
    } catch (e) {
      if (attempt === 1) return { ok: false, error: String(e) };
    }
  }
  return { ok: false, error: "unreachable" };
}
