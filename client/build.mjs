// Standalone client build (replaces the Muse `@hatch/space-sdk/build`
// helper, which only exists inside Muse).
//
// 1. Bun.build bundles `client/src/main.tsx` -> `client/dist/assets/*.js`.
// 2. The Tailwind CSS v4 CLI compiles `client/src/theme.css`
//    (which `@import`s tailwind + the safe-area plugin) ->
//    `client/dist/assets/theme.css`.
// 3. `client/dist/index.html` is generated from `client/index.html`,
//    pointing at the built JS + CSS instead of the TS source.

import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "..");
const DIST = join(ROOT, "client", "dist");

rmSync(DIST, { recursive: true, force: true });
mkdirSync(join(DIST, "assets"), { recursive: true });

// --- JS bundle ---
const result = await Bun.build({
  entrypoints: [join(ROOT, "client", "src", "main.tsx")],
  outdir: join(DIST, "assets"),
  target: "browser",
  minify: true,
  define: { "process.env.NODE_ENV": JSON.stringify("production") },
  naming: { entry: "[name]-[hash].[ext]", chunk: "[name]-[hash].[ext]", asset: "[name]-[hash].[ext]" },
});
if (!result.success) {
  for (const log of result.logs) console.error(log);
  throw new Error("Client JS build failed");
}
const jsFile = result.outputs.find((o) => o.path.endsWith(".js"));
if (!jsFile) throw new Error("Client JS build produced no .js output");
const jsName = jsFile.path.split("/").pop();

// Bun bundles the CSS imported by main.tsx, but it cannot run Tailwind's
// compiler, so drop any CSS it emitted and use the Tailwind CLI output.
for (const out of result.outputs) {
  if (out.path.endsWith(".css")) rmSync(out.path, { force: true });
}

// --- Tailwind CSS ---
const cssProc = Bun.spawnSync([
  "bun", "x", "@tailwindcss/cli",
  "-i", join(ROOT, "client", "src", "theme.css"),
  "-o", join(DIST, "assets", "theme.css"),
  "--minify",
], { cwd: ROOT, stdout: "inherit", stderr: "inherit" });
if (cssProc.exitCode !== 0) {
  throw new Error(`Tailwind CSS build failed (exit ${cssProc.exitCode})`);
}
if (!existsSync(join(DIST, "assets", "theme.css"))) {
  throw new Error("Tailwind CSS build produced no output");
}

// --- index.html ---
const html = readFileSync(join(ROOT, "client", "index.html"), "utf-8")
  .replace(
    '<script src="./src/main.tsx" type="module"></script>',
    `<link rel="stylesheet" href="./assets/theme.css" />\n    <script src="./assets/${jsName}" type="module"></script>`,
  );
writeFileSync(join(DIST, "index.html"), html);

console.log(`[build] client built: ${jsName} + theme.css`);
