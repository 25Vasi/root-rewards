/**
 * Load the admin overview TSX in Mocha: esbuild JSX, and stub auth,
 * moderation, and next/link so the panel can render without Firebase.
 */
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, extname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { transformSync } from "esbuild";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const srcRoot = join(root, "src");
const helpers = join(root, "tests/helpers");

const mocks = {
  "@/contexts/auth-context": pathToFileURL(join(helpers, "auth-context-mock.mjs")).href,
  "@/contexts/moderation-context": pathToFileURL(
    join(helpers, "moderation-context-mock.mjs")
  ).href,
  "next/link": pathToFileURL(join(helpers, "next-link-mock.mjs")).href,
};

function tryTs(basePath) {
  for (const candidate of [
    basePath,
    `${basePath}.ts`,
    `${basePath}.tsx`,
    join(basePath, "index.ts"),
    join(basePath, "index.tsx"),
  ]) {
    if (candidate.match(/\.(ts|tsx|mjs|js)$/) && existsSync(candidate)) {
      return candidate;
    }
  }
  return null;
}

export async function resolve(specifier, context, nextResolve) {
  if (specifier === "server-only") {
    return { url: "data:text/javascript,export {};", shortCircuit: true };
  }
  if (mocks[specifier]) {
    return { url: mocks[specifier], shortCircuit: true };
  }
  if (specifier.startsWith("@/")) {
    const file = tryTs(join(srcRoot, specifier.slice(2)));
    if (file) return { url: pathToFileURL(file).href, shortCircuit: true };
  }
  if (
    (specifier.startsWith("./") || specifier.startsWith("../")) &&
    context.parentURL?.startsWith("file:") &&
    context.parentURL.includes("/src/")
  ) {
    const file = tryTs(join(dirname(fileURLToPath(context.parentURL)), specifier));
    if (file) return { url: pathToFileURL(file).href, shortCircuit: true };
  }
  return nextResolve(specifier, context);
}

export async function load(url, context, nextLoad) {
  if (!url.startsWith("file:")) return nextLoad(url, context);
  const file = fileURLToPath(url);
  const ext = extname(file);
  if (ext !== ".ts" && ext !== ".tsx") return nextLoad(url, context);
  if (!file.replace(/\\/g, "/").includes("/src/")) return nextLoad(url, context);
  const source = readFileSync(file, "utf8");
  const result = transformSync(source, {
    loader: ext === ".tsx" ? "tsx" : "ts",
    format: "esm",
    target: "es2022",
    jsx: "automatic",
    sourcemap: "inline",
    sourcefile: file,
  });
  return { format: "module", shortCircuit: true, source: result.code };
}
