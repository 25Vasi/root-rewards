/**
 * Resolve/load hooks for VoiceNavControl UI tests:
 * - @/ → src/
 * - next/navigation → mock
 * - .ts/.tsx via esbuild (Node type-stripping does not support JSX)
 * - server-only → no-op
 */
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, extname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { transformSync } from "esbuild";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const srcRoot = join(root, "src");
const nextNavMock = pathToFileURL(
  join(root, "tests/helpers/next-navigation-mock.mjs")
).href;

function tryTs(basePath) {
  for (const candidate of [
    basePath,
    `${basePath}.ts`,
    `${basePath}.tsx`,
    join(basePath, "index.ts"),
    join(basePath, "index.tsx"),
  ]) {
    if (
      candidate.match(/\.(ts|tsx|mjs|js)$/) &&
      existsSync(candidate)
    ) {
      return candidate;
    }
  }
  return null;
}

export async function resolve(specifier, context, nextResolve) {
  if (specifier === "server-only") {
    return { url: "data:text/javascript,export {};", shortCircuit: true };
  }
  if (specifier === "next/navigation") {
    return { url: nextNavMock, shortCircuit: true };
  }
  if (specifier.startsWith("@/")) {
    const file = tryTs(join(srcRoot, specifier.slice(2)));
    if (file) {
      return { url: pathToFileURL(file).href, shortCircuit: true };
    }
  }
  if (
    (specifier.startsWith("./") || specifier.startsWith("../")) &&
    context.parentURL?.startsWith("file:") &&
    context.parentURL.includes("/src/")
  ) {
    const file = tryTs(
      join(dirname(fileURLToPath(context.parentURL)), specifier)
    );
    if (file) {
      return { url: pathToFileURL(file).href, shortCircuit: true };
    }
  }
  return nextResolve(specifier, context);
}

export async function load(url, context, nextLoad) {
  if (!url.startsWith("file:")) return nextLoad(url, context);
  const file = fileURLToPath(url);
  const ext = extname(file);
  if (ext !== ".ts" && ext !== ".tsx") return nextLoad(url, context);
  // Only transform app sources under src/ (leave node_modules alone).
  const normalized = file.replace(/\\/g, "/");
  if (!normalized.includes("/src/")) return nextLoad(url, context);

  const source = readFileSync(file, "utf8");
  const result = transformSync(source, {
    loader: ext === ".tsx" ? "tsx" : "ts",
    format: "esm",
    target: "es2022",
    jsx: "automatic",
    sourcemap: "inline",
    sourcefile: file,
  });
  return {
    format: "module",
    shortCircuit: true,
    source: result.code,
  };
}
