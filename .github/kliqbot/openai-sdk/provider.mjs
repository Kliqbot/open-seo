/** @typedef {import("@openrouter/ai-sdk-provider").LanguageModelV4} LanguageModel */
/** @typedef {{ apiKey: string, baseURL: string, fetch: typeof fetch }} ClientOptions */
/** @typedef {{ createOpenAI: (options: ClientOptions) => { responses: (modelId: string) => LanguageModel } }} ResponsesModule */

/**
 * @param {unknown} module
 * @returns {module is ResponsesModule}
 */
function hasResponsesFactory(module) {
  return (
    typeof module === "object" &&
    module !== null &&
    "createOpenAI" in module &&
    typeof module.createOpenAI === "function"
  );
}

/**
 * @param {{ apiKey: string, fetch?: typeof fetch }} options
 * @param {string} reasoningEffort
 * @returns {((modelId: string) => LanguageModel) & { chat: (modelId: string) => LanguageModel }}
 */
export function createDirectOpenAI(options, reasoningEffort) {
  const send = options.fetch ?? globalThis.fetch;
  /** @type {ClientOptions} */
  const settings = {
    apiKey: options.apiKey,
    baseURL: "https://api.openai.com/v1",
    async fetch(input, init) {
      const url = input instanceof Request ? input.url : String(input);
      if (new URL(url).href !== "https://api.openai.com/v1/responses") {
        throw new Error(
          "Direct OpenAI requests must use the official Responses endpoint",
        );
      }
      // Workers with older compatibility dates do not support redirect: "error".
      const response = await send(input, { ...init, redirect: "manual" });
      if ([301, 302, 303, 307, 308].includes(response.status)) {
        throw new TypeError("Direct OpenAI requests cannot follow redirects");
      }
      return response;
    },
  };

  /** @param {Parameters<LanguageModel["doGenerate"]>[0]} params */
  function configure(params) {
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
  }

  /**
   * @param {string} modelId
   * @returns {LanguageModel}
   */
  function createModel(modelId) {
    /** @type {Promise<LanguageModel> | undefined} */
    let pendingModel;
    function getModel() {
      pendingModel ??= import("@ai-sdk/openai").then(
        /** @param {unknown} module */
        (module) => {
          if (!hasResponsesFactory(module)) {
            throw new Error(
              "The deployment's OpenAI Responses provider is unavailable",
            );
          }
          return module.createOpenAI(settings).responses(modelId);
        },
      );
      return pendingModel;
    }

    return {
      specificationVersion: "v4",
      provider: "openai.responses",
      modelId,
      get supportedUrls() {
        return getModel().then((model) => model.supportedUrls);
      },
      async doGenerate(params) {
        return (await getModel()).doGenerate(configure(params));
      },
      async doStream(params) {
        return (await getModel()).doStream(configure(params));
      },
    };
  }

  // OpenSEO calls both provider(modelId) and provider.chat(modelId).
  return Object.assign(createModel, { chat: createModel });
}
