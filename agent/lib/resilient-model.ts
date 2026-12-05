import { wrapLanguageModel, type LanguageModelMiddleware } from "ai";
import { languageModel } from "./models";

export const MODEL_FAILURE_REPLY =
  "Sorry, I hit a technical problem and couldn't finish that. Nothing was changed on your file. I've logged it for your accountant; please try again in a few minutes.";

const usage = {
  inputTokens: { total: 0, noCache: 0, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 0, text: 0, reasoning: 0 },
};

// Transient errors are rethrown so eve retries them; anything else (billing, auth, bad model id)
// becomes an honest reply instead of a silent dead turn.
function shouldFallBack(err: unknown): boolean {
  return (err as { isRetryable?: boolean })?.isRetryable !== true;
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
      return await doGenerate();
    } catch (err) {
      if (!shouldFallBack(err)) throw err;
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
      if (!shouldFallBack(err)) throw err;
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
