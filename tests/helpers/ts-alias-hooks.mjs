/**
 * Node resolve hooks so tests can import real `src/**` TypeScript modules:
 * `@/` → src/, extensionless specifiers → `.ts`, and `server-only` → no-op.
 * Requires Node ≥ 22.18 (built-in type stripping).
 */
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const srcRoot = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "src");

function tryTs(basePath) {
  for (const candidate of [basePath, `${basePath}.ts`, `${basePath}.tsx`, join(basePath, "index.ts")]) {
    if (candidate.match(/\.(ts|tsx|mjs|js)$/) && existsSync(candidate)) return candidate;
  }
  return null;
}

function withFormat(file) {
  const format = /\.tsx?$/.test(file) ? "module-typescript" : undefined;
  return { url: pathToFileURL(file).href, shortCircuit: true, ...(format ? { format } : {}) };
}

export async function resolve(specifier, context, nextResolve) {
  if (specifier === "server-only") {
    return { url: "data:text/javascript,export {};", shortCircuit: true };
  }
  // Node ESM needs the explicit .js for Next's package exports.
  if (specifier === "next/server") {
    return nextResolve("next/server.js", context);
  }
  if (specifier.startsWith("@/")) {
    const file = tryTs(join(srcRoot, specifier.slice(2)));
    if (file) return withFormat(file);
  }
  if (
    (specifier.startsWith("./") || specifier.startsWith("../")) &&
    context.parentURL?.startsWith("file:") &&
    context.parentURL.includes("/src/")
  ) {
    const file = tryTs(join(dirname(fileURLToPath(context.parentURL)), specifier));
    if (file) return withFormat(file);
  }
  return nextResolve(specifier, context);
}
