import { access, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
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
const wrapper = await readFile(
  new URL("./openai-provider.mjs", import.meta.url),
  "utf8",
);

if (source.startsWith("// Kliqbot direct OpenAI provider wrapper")) {
  await access(backup);
} else {
  await writeFile(backup, source);
}

await writeFile(
  join(directory, "kliqbot-openai-config.mjs"),
  `export const reasoningEffort = ${JSON.stringify(effort)};\n`,
);
// Replace the entry without writing through a package-store hard link.
await writeFile(entry + ".kliqbot.tmp", wrapper);
await rename(entry + ".kliqbot.tmp", entry);
