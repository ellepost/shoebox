import { wrapLanguageModel, type LanguageModelMiddleware } from "ai";
import { languageModel } from "./models";

export const MODEL_FAILURE_REPLY =
  "Sorry, I hit a technical problem and couldn't finish that. Nothing was changed on your file. I've logged it for your accountant; please try again in a few minutes.";

const usage = {
  inputTokens: { total: 0, noCache: 0, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 0, text: 0, reasoning: 0 },
};

const RETRY_DELAYS_MS = [2_000, 6_000];
const MAX_RETRY_DELAY_MS = 20_000;

function isRetryable(err: unknown): boolean {
  return (err as { isRetryable?: boolean })?.isRetryable === true;
}

// Honour the provider's "retry in Ns" hint (Gemini free-tier rate limits) when it is short enough.
function retryDelay(err: unknown, attempt: number): number {
  const text = `${(err as Error)?.message ?? ""} ${(err as { responseBody?: string })?.responseBody ?? ""}`;
  const hinted = /retry in ([\d.]+)s/i.exec(text);
  const ms = hinted ? Math.ceil(Number(hinted[1]) * 1000) + 500 : RETRY_DELAYS_MS[attempt];
  return Math.min(ms, MAX_RETRY_DELAY_MS);
}

// Transient errors are retried here a couple of times; after that, or on anything else
// (billing, auth, bad model id), the sender gets an honest reply instead of a silent dead turn.
async function withRetries<T>(call: () => PromiseLike<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await call();
    } catch (err) {
      if (!isRetryable(err) || attempt >= RETRY_DELAYS_MS.length) throw err;
      await new Promise((r) => setTimeout(r, retryDelay(err, attempt)));
    }
  }
}

function logFailure(err: unknown) {
  const message = String((err as Error)?.message ?? err).slice(0, 300);
  console.error("[shoebox] model call failed, sending fallback reply", message);
  import("./store")
    .then(({ mutate, addEvent }) => mutate((s) => addEvent(s, "system", "model_failure", message.slice(0, 160))))
    .catch((e) => console.error("[shoebox] could not log model failure", e));
}

const fallback: LanguageModelMiddleware = {
  specificationVersion: "v4",
  async wrapGenerate({ doGenerate }) {
    try {
      return await withRetries(doGenerate);
    } catch (err) {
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
      return await withRetries(doStream);
    } catch (err) {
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

export function resilientModel(modelId: string) {
  return wrapLanguageModel({ model: languageModel(modelId), middleware: fallback });
}
