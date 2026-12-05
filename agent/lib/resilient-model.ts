import { wrapLanguageModel, type LanguageModelMiddleware } from "ai";
import { fallbacksFor, languageModel } from "./models";
import { replyDeduper, sentThisTurn } from "./reply";

export const MODEL_FAILURE_REPLY =
  "Sorry, I hit a technical problem and couldn't finish that. Nothing was changed on your file. I've logged it for your accountant; please try again in a few minutes.";

const usage = {
  inputTokens: { total: 0, noCache: 0, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 0, text: 0, reasoning: 0 },
};

const RETRY_DELAYS_MS = [2_000, 6_000];
const MAX_RETRY_DELAY_MS = 20_000;

// Models whose quota is spent (Gemini free tier allows ~20 requests/day per model), skipped until the hinted time.
const exhaustedUntil = new Map<string, number>();

function errorText(err: unknown): string {
  return `${(err as Error)?.message ?? ""} ${(err as { responseBody?: string })?.responseBody ?? ""}`;
}

function isAbort(err: unknown): boolean {
  const name = (err as Error)?.name;
  return name === "AbortError" || name === "TimeoutError" || /turn was cancelled/i.test(errorText(err));
}

function hintedDelayMs(err: unknown): number | null {
  const m = /retry in (?:(\d+)h)?(?:(\d+)m)?([\d.]+)s/i.exec(errorText(err));
  if (!m) return null;
  return ((Number(m[1] ?? 0) * 60 + Number(m[2] ?? 0)) * 60 + Number(m[3])) * 1000;
}

/** Quota spent for a long while, or the model is overloaded: move on to the next model instead of waiting. */
function shouldSwitchModel(err: unknown): boolean {
  const status = (err as { statusCode?: number })?.statusCode;
  const hinted = hintedDelayMs(err);
  return status === 503 || /per day|PerDay/i.test(errorText(err)) || (hinted !== null && hinted > MAX_RETRY_DELAY_MS);
}

function isRetryable(err: unknown): boolean {
  return (err as { isRetryable?: boolean })?.isRetryable === true;
}

async function withRetries<T>(call: () => PromiseLike<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await call();
    } catch (err) {
      if (isAbort(err) || shouldSwitchModel(err) || !isRetryable(err) || attempt >= RETRY_DELAYS_MS.length) throw err;
      const hinted = hintedDelayMs(err);
      await new Promise((r) => setTimeout(r, Math.min(hinted ? hinted + 500 : RETRY_DELAYS_MS[attempt], MAX_RETRY_DELAY_MS)));
    }
  }
}

/** Runs the call on the primary model, then on each fallback model whose quota isn't known to be spent. */
async function acrossModels<T>(primaryId: string, primary: () => PromiseLike<T>, onModel: (id: string) => PromiseLike<T>): Promise<T> {
  const ids = [primaryId, ...fallbacksFor(primaryId).filter((id) => id !== primaryId)];
  let lastErr: unknown;
  for (const id of ids) {
    if ((exhaustedUntil.get(id) ?? 0) > Date.now()) continue;
    try {
      return await withRetries(id === primaryId ? primary : () => onModel(id));
    } catch (err) {
      if (isAbort(err) || !shouldSwitchModel(err)) throw err;
      exhaustedUntil.set(id, Date.now() + Math.min(hintedDelayMs(err) ?? 60_000, 3_600_000));
      console.warn(`[shoebox] model ${id} unavailable, trying next:`, errorText(err).slice(0, 160));
      lastErr = err;
    }
  }
  // Every model is cooling down (e.g. a gateway-only setup after a 503): try the primary again rather than refuse the turn.
  if (lastErr === undefined) return withRetries(primary);
  throw lastErr;
}

/** Switches to the next model when one runs out of quota or is overloaded. */
export function modelChain(primaryId: string): LanguageModelMiddleware {
  const other = (id: string) => languageModel(id) as any;
  return {
    specificationVersion: "v4",
    wrapGenerate: ({ doGenerate, params }) => acrossModels(primaryId, doGenerate, (id) => other(id).doGenerate(params)),
    wrapStream: ({ doStream, params }) => acrossModels(primaryId, doStream, (id) => other(id).doStream(params)),
  };
}

function logFailure(err: unknown) {
  const message = String((err as Error)?.message ?? err).slice(0, 300);
  console.error("[shoebox] model call failed, sending fallback reply", message);
  import("./store")
    .then(({ mutate, addEvent }) => mutate((s) => addEvent(s, "system", "model_failure", message.slice(0, 160))))
    .catch((e) => console.error("[shoebox] could not log model failure", e));
}

// Anything the chain couldn't recover from (billing, auth, every model spent) gets an honest reply
// instead of a silent dead turn. A cancelled turn is left cancelled.
const fallbackReply: LanguageModelMiddleware = {
  specificationVersion: "v4",
  async wrapGenerate({ doGenerate }) {
    try {
      return await doGenerate();
    } catch (err) {
      if (isAbort(err)) throw err;
      logFailure(err);
      return {
        content: [{ type: "text", text: MODEL_FAILURE_REPLY }],
        finishReason: { unified: "stop", raw: "shoebox-fallback" },
        usage,
        warnings: [],
      };
    }
  },
  async wrapStream({ doStream }) {
    try {
      return await doStream();
    } catch (err) {
      if (isAbort(err)) throw err;
      logFailure(err);
      const id = "shoebox-fallback";
      return {
        stream: new ReadableStream({
          start(c) {
            c.enqueue({ type: "stream-start", warnings: [] });
            c.enqueue({ type: "text-start", id });
            c.enqueue({ type: "text-delta", id, delta: MODEL_FAILURE_REPLY });
            c.enqueue({ type: "text-end", id });
            c.enqueue({ type: "finish", usage, finishReason: { unified: "stop", raw: "shoebox-fallback" } });
            c.close();
          },
        }),
      };
    }
  },
};

// Within one response, a model sometimes writes the same reply twice (two text parts, or one part with the
// message repeated); Keiki would send both. Text written before a tool call is narration that Keiki never
// sends, so only repeats inside the same response are dropped.
const dedupeReply: LanguageModelMiddleware = {
  specificationVersion: "v4",
  async wrapGenerate({ doGenerate, params }) {
    const r = await doGenerate();
    const keep = replyDeduper(sentThisTurn(params.prompt as any));
    const content = r.content.flatMap((p: any) => {
      if (p.type !== "text") return [p];
      const text = keep(p.text);
      return text === null ? [] : [{ ...p, text }];
    });
    return { ...r, content };
  },
  async wrapStream({ doStream, params }) {
    const r = await doStream();
    const keep = replyDeduper(sentThisTurn(params.prompt as any));
    const held = new Map<string, { start: any; deltas: any[] }>();
    const emit = (c: TransformStreamDefaultController<any>, id: string, start: any, deltas: any[], out: string, text: string) => {
      c.enqueue(start);
      if (out === text) for (const d of deltas) c.enqueue(d);
      else {
        const providerMetadata = deltas.reduce((m, d) => d.providerMetadata ?? m, undefined);
        c.enqueue({ type: "text-delta", id, delta: out, ...(providerMetadata ? { providerMetadata } : {}) });
      }
    };
    const stream = r.stream.pipeThrough(
      new TransformStream<any, any>({
        transform(part, c) {
          if (part.type === "text-start") held.set(part.id, { start: part, deltas: [] });
          else if (part.type === "text-delta" && held.has(part.id)) held.get(part.id)!.deltas.push(part);
          else if (part.type === "text-end" && held.has(part.id)) {
            const { start, deltas } = held.get(part.id)!;
            held.delete(part.id);
            const text = deltas.map((d) => d.delta).join("");
            const out = keep(text);
            if (out === null) return;
            emit(c, part.id, start, deltas, out, text);
            c.enqueue(part);
          } else c.enqueue(part);
        },
        flush(c) {
          for (const [id, { start, deltas }] of held) {
            const text = deltas.map((d) => d.delta).join("");
            emit(c, id, start, deltas, text, text);
          }
        },
      }),
    );
    return { ...r, stream };
  },
};

export function resilientModel(modelId: string) {
  // First middleware is outermost: the chain runs inside the fallback reply.
  return wrapLanguageModel({ model: languageModel(modelId), middleware: [fallbackReply, dedupeReply, modelChain(modelId)] });
}

/** Same model chain without the text fallback, for structured calls such as document vision. */
export function chainedModel(modelId: string) {
  return wrapLanguageModel({ model: languageModel(modelId), middleware: modelChain(modelId) });
}
