import { createOpenRouter } from "@openrouter/ai-sdk-provider";
import { stepCountIs, streamText, tool } from "ai";
import { z } from "zod";

const apiKey = process.env.OPENAI_API_KEY;
const modelId = process.env.OPENAI_MODEL;
if (!apiKey || !modelId) {
  console.error(
    "::error::Set OPENAI_API_KEY and OPENAI_MODEL for the direct OpenAI check.",
  );
  process.exit(1);
}

const provider = createOpenRouter({
  apiKey,
  baseURL: "https://api.openai.com/v1",
});
const model = provider.chat(modelId, {
  usage: { include: true },
  extraBody: { reasoning: { effort: "max" } },
});

/** @type {unknown} */
let streamError;
try {
  const result = streamText({
    model,
    prompt:
      "Call confirm_ready with value 'ready', then report its result briefly.",
    tools: {
      confirm_ready: tool({
        description: "Return the synthetic deployment check status.",
        inputSchema: z.object({ value: z.literal("ready") }),
        execute: async () => "ready",
      }),
    },
    prepareStep: ({ stepNumber }) => ({
      toolChoice:
        stepNumber === 0 ? { type: "tool", toolName: "confirm_ready" } : "none",
    }),
    stopWhen: stepCountIs(2),
    maxOutputTokens: 1024,
    abortSignal: AbortSignal.timeout(45_000),
    onError: ({ error }) => {
      streamError = error;
    },
  });
  const [reply, steps] = await Promise.all([result.text, result.steps]);
  if (streamError) throw streamError;
  if (
    steps.length !== 2 ||
    !steps[0].toolResults.some(
      ({ toolName }) => toolName === "confirm_ready",
    ) ||
    !reply.trim()
  ) {
    throw new Error("Incomplete tool call");
  }
  console.log("Direct OpenAI streaming and tool calls passed.");
} catch (error) {
  const cause = streamError ?? error;
  const statusCode =
    typeof cause === "object" && cause !== null && "statusCode" in cause
      ? cause.statusCode
      : undefined;
  const status =
    typeof statusCode === "number" && Number.isInteger(statusCode)
      ? ` (HTTP ${statusCode})`
      : "";
  console.error(
    `::error::Direct OpenAI check failed${status}. Check API access, model availability, and quota.`,
  );
  process.exitCode = 1;
}
