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
  constructor(public code: "expired" | "download_failed" | "not_found", message: string) {
    super(message);
  }
}

export interface Downloaded {
  bytes: Uint8Array;
  mediaType: string;
  filename: string;
}

const EXT_TYPES: Record<string, string> = { pdf: "application/pdf", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", heic: "image/heic", webp: "image/webp" };
const guessType = (name: string) => EXT_TYPES[name.split(".").pop()?.toLowerCase() ?? ""] ?? "application/octet-stream";

/** Downloads a Keiki attachment immediately: signed URL, turn-scoped attachment id, or a local demo file in dev. */
export async function downloadAttachment(ctx: unknown, ref: string): Promise<Downloaded> {
  if (/^(demo\/|file:)/.test(ref)) {
    if (process.env.VERCEL || process.env.SHOEBOX_ALLOW_LOCAL_FILES !== "1") throw new AttachmentError("not_found", "Local files are disabled");
    const path = resolve(ref.replace(/^file:\/\//, ""));
    return { bytes: new Uint8Array(await readFile(path)), mediaType: guessType(path), filename: path.split("/").pop()! };
  }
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
    const where = `${new URL(url).host}${new URL(url).pathname}`;
    console.log(`[shoebox] attachment ref=${ref} fetch=${where} status=${res.status} body=${(await res.text()).slice(0, 200)}`);
  }
  if (res.status === 401 || res.status === 403 || res.status === 410) throw new AttachmentError("expired", `Attachment link expired (${res.status}) for ${ref}`);
  if (res.status === 404) throw new AttachmentError("not_found", `Attachment not found: ${ref}`);
  if (!res.ok) throw new AttachmentError("download_failed", `Download failed (${res.status}) for ${ref}`);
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
