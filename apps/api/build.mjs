// Bundles the api for Vercel into dist/index.js:  npm run build -w @vici/api
//
// Why a bundle: Vercel compiles every TypeScript file on its own with its own settings. That
// breaks our ESM imports without file extensions ("./create-app") and default imports such as
// helmet's, and our workspace packages (@vici/db, @vici/shared) export TypeScript source.
// esbuild turns src/index.ts and those packages into one JavaScript file.
//
// npm packages stay external: dist/index.js imports them from node_modules at run time and
// Vercel's file tracer copies them into the function, so their own files (the Prisma query
// compiler, pg) work unchanged. "express" therefore stays a plain import, which Vercel's Express
// detection needs to accept the file as the entrypoint.
//
// Locally the api keeps running from source with tsx (npm run dev / start); dist/ is git-ignored.
import { isAbsolute } from "node:path";
import { build } from "esbuild";

/** Bare imports ("express", "@prisma/client/...", "node:fs") stay imports; @vici/* is bundled. */
const externalNpmPackages = {
  name: "external-npm-packages",
  setup(b) {
    b.onResolve({ filter: /^[^./]/ }, (args) => {
      if (args.kind === "entry-point" || isAbsolute(args.path) || args.path.startsWith("@vici/")) return undefined;
      return { path: args.path, external: true };
    });
  },
};

await build({
  entryPoints: ["src/index.ts"],
  outfile: "dist/index.js",
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node22",
  plugins: [externalNpmPackages],
  logLevel: "info",
});
