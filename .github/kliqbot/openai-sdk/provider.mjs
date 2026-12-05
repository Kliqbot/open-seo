export function createDirectOpenAI(options, reasoningEffort) {
  const send = options.fetch ?? globalThis.fetch;
  const settings = {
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
  };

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

  return (modelId) => {
    let pendingModel;
    function getModel() {
      pendingModel ??= import("@ai-sdk/openai").then(({ createOpenAI }) =>
        createOpenAI(settings).responses(modelId),
      );
      return pendingModel;
    }

    return {
      specificationVersion: "v3",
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
  };
}
