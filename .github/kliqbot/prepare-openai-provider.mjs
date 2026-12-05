import { access, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

const effort = process.env.OPENAI_REASONING_EFFORT || "high";
if (!["none", "low", "medium", "high", "xhigh", "max"].includes(effort)) {
  console.error(
    "::error::Set OPENAI_REASONING_EFFORT to none, low, medium, high, xhigh, or max.",
  );
  process.exit(1);
}

const entry = fileURLToPath(import.meta.resolve("@openrouter/ai-sdk-provider"));
const directory = dirname(entry);
const backup = join(directory, "index.kliqbot-upstream.mjs");
const source = await readFile(entry, "utf8");
const adapter = fileURLToPath(
  new URL("./openai-sdk/provider.mjs", import.meta.url),
);
await access(adapter);
const adapterPath = "./" + relative(directory, adapter).split(sep).join("/");
const wrapper = [
  "// Kliqbot direct OpenAI provider wrapper",
  'import { createOpenRouter as upstream } from "./index.kliqbot-upstream.mjs";',
  "import { createDirectOpenAI } from " + JSON.stringify(adapterPath) + ";",
  'export * from "./index.kliqbot-upstream.mjs";',
  "export function createOpenRouter(options = {}) {",
  '  return ["https://api.openai.com/v1", "https://api.openai.com/v1/"].includes(options.baseURL)',
  "    ? createDirectOpenAI(options, " + JSON.stringify(effort) + ")",
  "    : upstream(options);",
  "}",
  "",
].join("\n");

if (source.startsWith("// Kliqbot direct OpenAI provider wrapper")) {
  await access(backup);
} else {
  await writeFile(backup, source);
}

// Replace the entry without writing through a package-store hard link.
await writeFile(entry + ".kliqbot.tmp", wrapper);
await rename(entry + ".kliqbot.tmp", entry);
