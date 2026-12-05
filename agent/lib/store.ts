import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import seed from "./data/brightwater.json" with { type: "json" };

export type ItemStatus = "open" | "needs_review" | "cleared";
export interface Item {
  id: string;
  type: string;
  description: string;
  verification_rule: string;
  expected: Record<string, unknown>;
  status: ItemStatus;
  evidence: unknown;
  note: string | null;
}
export interface Decision {
  id: string;
  item_id: string;
  question: string;
  suggested_treatment: string;
  evidence: unknown;
  status: "pending" | "approved" | "rejected";
  note: string | null;
  created_at: string;
  resolved_at: string | null;
}
export interface ShoeboxEvent {
  at: string;
  actor: "client" | "accountant" | "agent" | "system";
  action: string;
  detail: string;
}
export interface ClientState {
  id: string;
  name: string;
  contact: string;
  fiscalYearEnd: string;
  fiscalYearStart: string;
  trialBalance: Record<string, number>;
  items: Item[];
  decisions: Decision[];
  events: ShoeboxEvent[];
  nextDecision: number;
  outreachStartedAt: string | null;
}

const KEY = "shoebox:client:brightwater";

export function seedState(): ClientState {
  const s = structuredClone(seed) as unknown as Omit<ClientState, "decisions" | "events" | "nextDecision" | "outreachStartedAt">;
  return { ...s, decisions: [], events: [], nextDecision: 1, outreachStartedAt: null };
}

function redisConfig(): { url: string; token: string } | null {
  const url = process.env.UPSTASH_REDIS_REST_URL ?? process.env.KV_REST_API_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN ?? process.env.KV_REST_API_TOKEN;
  return url && token ? { url: url.replace(/\/$/, ""), token } : null;
}

async function redis(command: unknown[]): Promise<unknown> {
  const cfg = redisConfig()!;
  const res = await fetch(cfg.url, {
    method: "POST",
    headers: { Authorization: `Bearer ${cfg.token}`, "Content-Type": "application/json" },
    body: JSON.stringify(command),
  });
  if (!res.ok) throw new Error(`Redis ${res.status}`);
  const body = (await res.json()) as { result?: unknown; error?: string };
  if (body.error) throw new Error(`Redis: ${body.error}`);
  return body.result;
}

const FILE = process.env.SHOEBOX_STATE_FILE ?? (process.env.VERCEL ? "/tmp/shoebox-state.json" : ".shoebox/state.json");

/** Short-lived key/value (Redis when configured, else this instance's memory). */
const memKv = new Map<string, { value: string; until: number }>();
export async function kvSet(key: string, value: string, ttlSeconds: number): Promise<void> {
  if (redisConfig()) {
    await redis(["SET", key, value, "EX", ttlSeconds]);
    return;
  }
  memKv.set(key, { value, until: Date.now() + ttlSeconds * 1000 });
}
export async function kvGet(key: string): Promise<string | null> {
  if (redisConfig()) return (await redis(["GET", key])) as string | null;
  const hit = memKv.get(key);
  return hit && hit.until > Date.now() ? hit.value : null;
}

export function storageBackend(): "redis" | "file" {
  return redisConfig() ? "redis" : "file";
}

export async function loadState(): Promise<ClientState> {
  if (redisConfig()) {
    const raw = (await redis(["GET", KEY])) as string | null;
    if (raw) return JSON.parse(raw) as ClientState;
  } else {
    try {
      return JSON.parse(await readFile(FILE, "utf8")) as ClientState;
    } catch {}
  }
  const fresh = seedState();
  await saveState(fresh);
  return fresh;
}

export async function saveState(state: ClientState): Promise<void> {
  if (redisConfig()) {
    await redis(["SET", KEY, JSON.stringify(state)]);
    return;
  }
  await mkdir(dirname(FILE), { recursive: true });
  await writeFile(FILE, JSON.stringify(state, null, 2));
}

let queue: Promise<unknown> = Promise.resolve();

/** Serialized read-modify-write. Redis path uses an optimistic WATCH-free lock key. */
export async function mutate<T>(fn: (s: ClientState) => T | Promise<T>): Promise<T> {
  const run = async () => {
    const lockKey = `${KEY}:lock`;
    if (redisConfig()) {
      for (let i = 0; i < 50; i++) {
        if ((await redis(["SET", lockKey, "1", "NX", "PX", "5000"])) === "OK") break;
        await new Promise((r) => setTimeout(r, 100));
      }
    }
    try {
      const s = await loadState();
      const out = await fn(s);
      await saveState(s);
      return out;
    } finally {
      if (redisConfig()) await redis(["DEL", lockKey]).catch(() => {});
    }
  };
  const p = queue.then(run, run);
  queue = p.catch(() => {});
  return p;
}

export function addEvent(s: ClientState, actor: ShoeboxEvent["actor"], action: string, detail: string) {
  s.events.push({ at: new Date().toISOString(), actor, action, detail });
  if (s.events.length > 200) s.events.splice(0, s.events.length - 200);
}

export async function resetState(): Promise<ClientState> {
  const fresh = seedState();
  addEvent(fresh, "system", "reset", "Demo data restored to seed");
  await saveState(fresh);
  return fresh;
}
