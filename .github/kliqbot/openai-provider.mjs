// Kliqbot direct OpenAI provider wrapper
import { createOpenRouter as createUpstreamProvider } from "./index.kliqbot-upstream.mjs";
import { reasoningEffort } from "./kliqbot-openai-config.mjs";

export * from "./index.kliqbot-upstream.mjs";

const openaiBaseURL = "https://api.openai.com/v1";

export function createOpenRouter(options = {}) {
  if (options.baseURL?.replace(/\/$/, "") !== openaiBaseURL) {
    return createUpstreamProvider(options);
  }

  const send = options.fetch ?? globalThis.fetch;
  return createUpstreamProvider({
    ...options,
    fetch(input, init) {
      if (new URL(input).href !== openaiBaseURL + "/chat/completions") {
        throw new Error(
          "Direct OpenAI requests must use the official Chat Completions endpoint",
        );
      }

      const { usage, reasoning, include_reasoning, max_tokens, ...body } =
        JSON.parse(init.body);
      if (max_tokens !== undefined) body.max_completion_tokens ??= max_tokens;
      if (reasoning || include_reasoning)
        body.reasoning_effort = reasoningEffort;
      if (body.stream && usage?.include) {
        body.stream_options = { ...body.stream_options, include_usage: true };
      }

      return send(input, {
        ...init,
        body: JSON.stringify(body),
        redirect: "error",
      });
    },
  });
}
