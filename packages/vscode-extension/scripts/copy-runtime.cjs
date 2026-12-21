const { copyFileSync, mkdirSync, readdirSync } = require("node:fs");
const path = require("node:path");

const extensionDir = path.resolve(__dirname, "..");
const typescriptLib = path.dirname(require.resolve("typescript"));
const bundledSdk = path.join(extensionDir, "dist", "tslib");

const declarations = readdirSync(typescriptLib).filter(
  (name) => /^lib(?:\..+)?\.d\.ts$/.test(name),
);
if (!declarations.includes("lib.d.ts")) {
  throw new Error("The installed TypeScript SDK is missing lib.d.ts.");
}

mkdirSync(bundledSdk, { recursive: true });
for (const name of ["typescript.js", ...declarations]) {
  copyFileSync(path.join(typescriptLib, name), path.join(bundledSdk, name));
}
for (const name of ["LICENSE.txt", "ThirdPartyNoticeText.txt"]) {
  copyFileSync(path.join(typescriptLib, "..", name), path.join(bundledSdk, name));
}
copyFileSync(path.join(extensionDir, "..", "..", "LICENSE"), path.join(extensionDir, "LICENSE"));
