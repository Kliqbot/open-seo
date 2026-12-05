import { createOpenAI } from "@ai-sdk/openai";
import { wrapLanguageModel } from "ai";

export function createDirectOpenAI(options, reasoningEffort) {
  const send = options.fetch ?? globalThis.fetch;
  const provider = createOpenAI({
    apiKey: options.apiKey,
    baseURL: "https://api.openai.com/v1",
    fetch(input, init) {
      if (new URL(input).href !== "https://api.openai.com/v1/responses") {
        throw new Error(
          "Direct OpenAI requests must use the official Responses endpoint",
        );
      }
      return send(input, { ...init, redirect: "error" });
    },
  });

  return (modelId) =>
    wrapLanguageModel({
      model: provider.responses(modelId),
      middleware: {
        specificationVersion: "v3",
        async transformParams({ params }) {
          return {
            ...params,
            providerOptions: {
              ...params.providerOptions,
              openai: {
                ...params.providerOptions?.openai,
                reasoningEffort,
                store: false,
                include: ["reasoning.encrypted_content"],
              },
            },
          };
        },
      },
    });
}
