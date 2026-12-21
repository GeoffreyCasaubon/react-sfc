import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { readFile, writeFile } from "node:fs/promises";
import { connect, createServer } from "node:net";
import { createRequire } from "node:module";
import { setTimeout as delay } from "node:timers/promises";
import { chromium } from "playwright";

const [mode, bundler] = process.argv.slice(2);
assert(["dev", "prod"].includes(mode) && ["webpack", "turbopack"].includes(bundler),
  "Usage: pnpm test:e2e {dev|prod} {webpack|turbopack}; build first for prod");

const require = createRequire(import.meta.url);
const next = require.resolve("next/dist/bin/next");
const fixture = new URL("../src/components/Hello.rsfc", import.meta.url);
const original = await readFile(fixture, "utf8");
const host = "127.0.0.1";
const probe = createServer().listen(0, host);
await once(probe, "listening");
const { port } = probe.address();
await new Promise((resolve) => probe.close(resolve));
const url = `http://${host}:${port}`;
const args = mode === "dev" ? ["dev", `--${bundler}`] : ["start"];
const server = spawn(process.execPath, [next, ...args, "-H", host, "-p", String(port)], {
  stdio: "inherit",
  env: { ...process.env, NEXT_TELEMETRY_DISABLED: "1" },
});
const exited = once(server, "exit");
let browser;
let changed = false;
try {
  // Wait for the TCP listener, but let the actual browser trigger the first build.
  const started = Date.now();
  while (true) {
    assert(server.exitCode === null, "Next exited before it started");
    assert(Date.now() - started < 90_000, "Timed out starting Next");
    const ready = await new Promise((resolve) => {
      const socket = connect({ host, port });
      socket.once("connect", () => { socket.destroy(); resolve(true); });
      socket.once("error", () => resolve(false));
    });
    if (ready) break;
    await delay(250);
  }

  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
  const page = await browser.newPage();
  const pageErrors = [];
  page.on("pageerror", error => pageErrors.push(error.message));
  const response = await page.goto(url, { timeout: 90_000 });
  assert(response?.ok(), `Page returned HTTP ${response?.status()}`);
  const html = await response.text();
  assert.match(html, /Server-Rendered Props/);
  assert.match(html, /<button[^>]*>0<\/button>/);
  await assertServerStyles(page);
  if (mode === "prod") {
    const noJs = await browser.newPage({ javaScriptEnabled: false });
    try {
      const response = await noJs.goto(url);
      assert(response?.ok());
      await assertServerStyles(noJs);
      assert.equal(await noJs.getByRole("button", { name: "0", exact: true })
        .evaluate(el => getComputedStyle(el).backgroundColor), "rgb(0, 112, 243)");
    } finally {
      await noJs.close();
    }
  }
  await page.getByRole("heading", { name: /React 19 \+ Next\.js/ }).waitFor();
  await page.waitForLoadState("networkidle");
  const counter = page.getByRole("button", { name: "0", exact: true });
  const incremented = page.getByRole("button", { name: "1", exact: true });
  // On the first dev request the button can be visible before hydration.
  for (let attempt = 0; attempt < 5 && !await incremented.isVisible(); attempt++) {
    if (await counter.isVisible()) await counter.click();
    try {
      await incremented.waitFor({ timeout: 1_000 });
    } catch (error) {
      if (error.name !== "TimeoutError") throw error;
    }
  }
  await page.mouse.move(0, 0);
  await page.getByRole("button", { name: "1", exact: true }).waitFor();
  assert.equal(await page.getByRole("button", { name: "1", exact: true })
    .evaluate(el => getComputedStyle(el).backgroundColor), "rgb(0, 112, 243)");

  assert.equal(await page.locator("style[data-rsfc-refresh]").count(), 0, "Next must own the stylesheet");
  if (mode === "dev") {
    const edited = original.replace("useState counter:", "Refresh counter:")
      .replace("background: #0070f3;", "background: #c70c22;");
    assert.notEqual(edited, original);
    const navigation = await page.evaluate(() => performance.timeOrigin);
    changed = true;
    await writeFile(fixture, edited);
    await page.getByText("Refresh counter:", { exact: false }).waitFor({ timeout: 45_000 });
    await page.waitForFunction(() => {
      const button = [...document.querySelectorAll("button")].find(el => el.textContent === "1");
      return button && getComputedStyle(button).backgroundColor === "rgb(199, 12, 34)";
    });

    await writeFile(fixture, edited.replace("background: #c70c22;", "font-weight: 700;"));
    await page.waitForFunction(() => {
      const button = [...document.querySelectorAll("button")].find(el => el.textContent === "1");
      return button && getComputedStyle(button).fontWeight === "700";
    });
    const currentColor = await page.getByRole("button", { name: "1", exact: true })
      .evaluate(el => getComputedStyle(el).backgroundColor);
    assert.notEqual(currentColor, "rgb(199, 12, 34)");
    assert.notEqual(currentColor, "rgb(0, 112, 243)");
    assert.equal(await page.evaluate(() => performance.timeOrigin), navigation, "Refresh must not reload the document");
  }
  assert.deepEqual(pageErrors, []);
  console.log(`RSFC Next.js ${bundler} ${mode} smoke passed`);
} finally {
  if (changed) await writeFile(fixture, original);
  await browser?.close();
  if (server.exitCode === null && server.signalCode === null) {
    server.kill("SIGTERM");
    await exited;
  }
}


async function assertServerStyles(page) {
  const card = page.getByTestId("server-card");
  const styles = await card.evaluate(el => {
    const computed = getComputedStyle(el);
    return [computed.backgroundColor, computed.outlineColor];
  });
  assert.deepEqual(styles, ["rgb(240, 247, 255)", "rgb(10, 20, 30)"]);
}
