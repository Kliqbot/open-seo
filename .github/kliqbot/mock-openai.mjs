import assert from "node:assert/strict";
import { createOpenRouter } from "@openrouter/ai-sdk-provider";
import { generateText, tool } from "ai";
import { z } from "zod";

/** @type {Request[]} */
const requests = [];
const provider = createOpenRouter({
  apiKey: "synthetic-test-key",
  baseURL: "https://api.openai.com/v1",
  async fetch(input, options) {
    requests.push(new Request(input, options));
    return Response.redirect("https://example.invalid/", 307);
  },
});

const settings = {
  usage: { include: true },
  extraBody: { reasoning: { effort: "max" } },
};

// Research uses provider(modelId); Agent uses provider.chat(modelId).
for (const useChat of [false, true]) {
  await assert.rejects(
    generateText({
      model: useChat
        ? provider.chat("gpt-5.6-luna", settings)
        : provider("gpt-5.6-luna", settings),
      prompt: "Check the request format.",
      tools: { confirm_ready: tool({ inputSchema: z.object({}) }) },
      maxOutputTokens: 1024,
      maxRetries: 0,
    }),
    /Direct OpenAI requests cannot follow redirects/,
  );

  const request = requests.pop();
  assert.ok(request);
  assert.equal(request.url, "https://api.openai.com/v1/responses");
  assert.equal(request.redirect, "manual");
  assert.equal(
    request.headers.get("authorization"),
    "Bearer synthetic-test-key",
  );
  const body = z
    .looseObject({
      model: z.string(),
      reasoning: z.object({ effort: z.string() }),
      max_output_tokens: z.number(),
      tools: z.array(z.object({ name: z.string() })),
      store: z.boolean(),
      include: z.array(z.string()),
    })
    .parse(await request.json());
  assert.equal(body.model, "gpt-5.6-luna");
  assert.equal(
    body.reasoning.effort,
    process.env.OPENAI_REASONING_EFFORT || "high",
  );
  assert.equal(body.max_output_tokens, 1024);
  assert.equal(body.tools[0]?.name, "confirm_ready");
  assert.equal(body.store, false);
  assert.ok(body.include.includes("reasoning.encrypted_content"));
  assert.ok(!("usage" in body));
}
