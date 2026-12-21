import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { createServer } from "vite";
import config from "../vite.config";

it("instruments RSFC components for the React Refresh dev client but not SSR", async () => {
  const server = await createServer({
    ...config,
    configFile: false,
    root: fileURLToPath(new URL("../", import.meta.url)),
    optimizeDeps: { noDiscovery: true },
    server: { middlewareMode: true, watch: null, ws: false },
  });
  try {
    const client = await server.environments.client.transformRequest("/src/Hello.rsfc");
    expect(client?.code).toContain("RSFC__Component");
    expect(client?.code).toContain("$RefreshReg$");
    expect(client?.code).toContain("validateRefreshBoundaryAndEnqueueUpdate");

    const ssr = await server.environments.ssr.transformRequest("/src/Hello.rsfc");
    expect(ssr?.code).toContain("RSFC__Component");
    expect(ssr?.code).not.toContain("$RefreshReg$");
    expect(ssr?.code).not.toContain("validateRefreshBoundaryAndEnqueueUpdate");
  } finally {
    await server.close();
  }
});
