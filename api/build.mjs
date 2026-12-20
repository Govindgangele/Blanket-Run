import { build } from "esbuild";
import { readFileSync } from "node:fs";
const stub = readFileSync("../domain/index.ts", "utf8").includes(
  "BOUNDARY_STUB",
);
if (stub && process.argv.includes("--release"))
  throw Error("Release blocked: Member B domain stub");
if (stub) console.warn("Local bundles only: domain is a stub");
await build({
  entryPoints: ["src/http.ts", "src/sweep.ts"],
  bundle: true,
  platform: "node",
  target: "node24",
  format: "esm",
  banner: {
    js: "import {createRequire} from 'node:module'; const require=createRequire(import.meta.url);",
  },
  outdir: "dist",
  outExtension: { ".js": ".mjs" },
});
