const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { createVSIX, listFiles, PackageManager, publishVSIX } = require("@vscode/vsce");
const { build } = require("tsup");

const extensionDir = path.resolve(__dirname, "..");
const manifest = require("../package.json");
const packagePath = path.join(extensionDir, manifest.name + "-" + manifest.version + ".vsix");
const pluginName = "@g-casau/rsfc-typescript-plugin";
const pluginDir = path.resolve(extensionDir, "../typescript-plugin");
const plugin = require(path.join(pluginDir, "package.json"));

async function packageExtension() {
  const stage = await fs.mkdtemp(path.join(os.tmpdir(), "rsfc-vsix-"));
  try {
    // Keep VSCE's existing file selection. Never copy the workspace node_modules
    // tree: the extension host and language server are already bundled.
    const files = await listFiles({ cwd: extensionDir, packageManager: PackageManager.None });
    for (const required of ["dist/extension.js", "dist/server.js", "dist/tslib/lib.d.ts", "LICENSE"]) {
      if (!files.includes(required)) throw new Error("Build the extension before packaging (missing " + required + ").");
    }
    for (const file of files) {
      const target = path.join(stage, file);
      await fs.mkdir(path.dirname(target), { recursive: true });
      await fs.copyFile(path.join(extensionDir, file), target);
    }

    // VS Code's TypeScript extension resolves its contributions from the
    // installed extension's node_modules, not the extension-host bundle.
    const pluginOutput = path.join(stage, "node_modules", pluginName);
    await fs.mkdir(pluginOutput, { recursive: true });
    await build({
      config: false,
      entry: { index: path.join(pluginDir, "src", "index.ts") },
      outDir: pluginOutput,
      platform: "node",
      target: "node18",
      format: ["cjs"],
      outExtension: () => ({ js: ".js" }),
      // Keep the standalone plugin usable outside this workspace.
      noExternal: [/./],
    });
    await fs.writeFile(path.join(pluginOutput, "package.json"), JSON.stringify({
      name: pluginName,
      version: plugin.version,
      main: "./index.js",
      license: manifest.license,
    }));

    const { devDependencies, ...packedManifest } = manifest;
    packedManifest.dependencies = { [pluginName]: plugin.version };
    await fs.writeFile(path.join(stage, "package.json"), JSON.stringify(packedManifest));
    // Only the two files of the staged dependency are eligible for the VSIX.
    await fs.writeFile(path.join(stage, ".vscodeignore"), [
      "**/node_modules/**",
      "!node_modules/" + pluginName + "/index.js",
      "!node_modules/" + pluginName + "/package.json",
      "",
    ].join("\n"));
    await createVSIX({
      cwd: stage,
      packagePath,
      dependencies: true,
      useYarn: false,
    });
  } finally {
    await fs.rm(stage, { recursive: true, force: true });
  }
}

async function main() {
  if (process.argv[2] === "--publish") {
    // The workflow already built and uploaded this exact binary. Do not
    // silently rebuild from the workspace or omit the staged dependency.
    await fs.access(packagePath);
    await publishVSIX(packagePath);
  } else {
    await packageExtension();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
