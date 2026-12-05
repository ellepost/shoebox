export type Role = "client" | "accountant" | "unknown";

/** Normalizes an iMessage handle: E.164 phone numbers or Apple ID emails. */
export function normalizeHandle(raw: string | null | undefined): string {
  if (!raw) return "";
  let h = String(raw).trim().toLowerCase();
  h = h.replace(/^(imessage|sms|tel|mailto):/, "");
  if (h.includes("@")) return h;
  const digits = h.replace(/[^\d+]/g, "");
  if (!digits) return h;
  if (digits.startsWith("+")) return "+" + digits.slice(1).replace(/\D/g, "");
  const d = digits.replace(/\D/g, "");
  if (d.length === 10) return "+1" + d;
  if (d.length === 11 && d.startsWith("1")) return "+" + d;
  return "+" + d;
}

export function roleFor(rawSender: string | null | undefined): Role {
  const sender = normalizeHandle(rawSender);
  if (!sender) return "unknown";
  const accountant = normalizeHandle(process.env.ACCOUNTANT_HANDLE);
  const client = normalizeHandle(process.env.CLIENT_HANDLE);
  if (accountant && sender === accountant) return "accountant";
  if (client && sender === client) return "client";
  return "unknown";
}

interface CtxLike {
  session?: { auth?: { current?: { principalId?: string | null } | null } };
}

/** Role of whoever sent the current turn, from the transport identity (never from message text). */
export function callerRole(ctx: unknown): { role: Role; raw: string | null } {
  const raw = (ctx as CtxLike)?.session?.auth?.current?.principalId ?? null;
  const role = roleFor(raw);
  console.log(`[shoebox] sender raw=${raw ?? "(none)"} role=${role}`);
  return { role, raw };
}

export function maskHandle(h: string | null | undefined): string {
  const n = normalizeHandle(h);
  if (!n) return "(none)";
  if (n.includes("@")) return n.replace(/^(.).*(@.*)$/, "$1***$2");
  return `***${n.slice(-4)}`;
}
