import assert from "node:assert/strict";

process.env.OPENAI_API_KEY = "synthetic-test-key";
process.env.OPENAI_MODEL = "gpt-5.6-luna";

let calls = 0;
globalThis.fetch = async (input, options) => {
  const request = new Request(input, options);
  assert.equal(request.url, "https://api.openai.com/v1/chat/completions");
  assert.equal(request.redirect, "error");
  assert.equal(
    request.headers.get("authorization"),
    "Bearer synthetic-test-key",
  );

  const body = await request.json();
  assert.equal(body.model, "gpt-5.6-luna");
  assert.equal(body.stream, true);
  assert.equal(body.stream_options.include_usage, true);
  assert.equal(
    body.reasoning_effort,
    process.env.OPENAI_REASONING_EFFORT || "high",
  );
  assert.equal(body.max_completion_tokens, 1024);
  for (const name of [
    "usage",
    "reasoning",
    "include_reasoning",
    "max_tokens",
  ]) {
    assert.ok(!(name in body));
  }

  const first = calls++ === 0;
  if (first) {
    assert.equal(body.tool_choice.function.name, "confirm_ready");
  } else {
    assert.ok(
      body.messages.some(
        ({ role, tool_call_id }) =>
          role === "tool" && tool_call_id === "call_demo",
      ),
    );
    assert.equal(body.tool_choice, "none");
  }

  const header = {
    id: "chatcmpl-mock",
    object: "chat.completion.chunk",
    model: "gpt-5.6-luna",
    created: 1,
  };
  const delta = first
    ? {
        role: "assistant",
        tool_calls: [
          {
            index: 0,
            id: "call_demo",
            type: "function",
            function: {
              name: "confirm_ready",
              arguments: JSON.stringify({ value: "ready" }),
            },
          },
        ],
      }
    : { role: "assistant", content: "Ready." };
  const completion = first ? "tool_calls" : "stop";
  const events = [
    { ...header, choices: [{ index: 0, delta, finish_reason: null }] },
    {
      ...header,
      choices: [{ index: 0, delta: {}, finish_reason: completion }],
    },
    {
      ...header,
      choices: [],
      usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
    },
  ];
  return new Response(
    events.map((chunk) => `data: ${JSON.stringify(chunk)}\n\n`).join("") +
      "data: [DONE]\n\n",
    {
      headers: { "content-type": "text/event-stream" },
    },
  );
};

process.on("exit", () => assert.equal(calls, 2));
