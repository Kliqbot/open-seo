import assert from "node:assert/strict";
import { createOpenRouter } from "@openrouter/ai-sdk-provider";
import { generateText, tool } from "ai";
import { z } from "zod";

/** @type {{ request?: Request }} */
const captured = {};
const provider = createOpenRouter({
  apiKey: "synthetic-test-key",
  baseURL: "https://api.openai.com/v1",
  async fetch(input, options) {
    captured.request = new Request(input, options);
    return Response.redirect("https://example.invalid/", 307);
  },
});

await assert.rejects(
  generateText({
    model: provider("gpt-5.6-luna", {
      usage: { include: true },
      extraBody: { reasoning: { effort: "max" } },
    }),
    prompt: "Check the request format.",
    tools: { confirm_ready: tool({ inputSchema: z.object({}) }) },
    maxOutputTokens: 1024,
    maxRetries: 0,
  }),
  /Direct OpenAI requests cannot follow redirects/,
);

const { request } = captured;
assert.ok(request);
assert.equal(request.url, "https://api.openai.com/v1/responses");
assert.equal(request.redirect, "manual");
assert.equal(request.headers.get("authorization"), "Bearer synthetic-test-key");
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
