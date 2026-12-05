import { callerRole, type Role } from "./roles";

export class RoleError extends Error {}

/** Resolves the caller's role from the transport identity. Dev-only override for `eve dev`. */
export function role(ctx: unknown): Role {
  const dev = process.env.SHOEBOX_DEV_ROLE as Role | undefined;
  if (dev && !process.env.VERCEL && process.env.NODE_ENV !== "production") return dev;
  return callerRole(ctx).role;
}

export function requireRole(ctx: unknown, allowed: Role[]): Role {
  const r = role(ctx);
  if (!allowed.includes(r)) {
    throw new RoleError(
      r === "unknown"
        ? "REFUSED: this sender is not a recognized contact. Politely say this line is private and share no client data."
        : `REFUSED: only the ${allowed.join(" or ")} can do this. Do not perform it; tell the sender politely.`,
    );
  }
  return r;
}

export const JUDGMENT_TYPES = new Set(["asset_invoice", "question"]);
export const fmtMoney = (n: number) => n.toLocaleString("en-CA", { style: "currency", currency: "CAD" });
