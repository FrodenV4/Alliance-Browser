const assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os"),
  { _electron } = require("playwright-core");
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "Alliance-route-"));
(async () => {
  let app, page;
  const launch = async () => {
    app = await _electron.launch({
      ...(process.env.PACKAGED
        ? { executablePath: path.resolve("dist/Alliance/Alliance.exe") }
        : { args: ["."] }),
      env: { ...process.env, ALLIANCE_TEST_PROFILE: profile },
    });
    page = await app.firstWindow();
    page.setDefaultTimeout(7000);
    page.on("pageerror", console.error);
    await page.waitForSelector(".tab");
  };
  const phase = (p) =>
    page.waitForSelector('#torSwitch[data-phase="' + p + '"]', {
      timeout: 10000,
    });
  const connected = async () => {
    await page.waitForFunction(
      () => ["on", "failed"].includes(route.phase),
      null,
      { timeout: 155000 },
    );
    const status = await page.evaluate(() => route);
    assert.equal(status.phase, "on", status.message);
    assert(require("node:net").isIP(status.ip));
    if (status.selected !== "auto")
      assert.equal(status.country, status.selected);
    console.log("Tor connected", status.country);
  };
  const check = async () =>
    app.evaluate(async ({ session }) => {
      const s = session.fromPartition("persist:sites");
      const r = await s.fetch("https://check.torproject.org/api/ip", {
        credentials: "omit",
        cache: "no-store",
        signal: AbortSignal.timeout(30000),
      });
      return (await r.json()).IsTor;
    });
  try {
    await launch();
    await phase("off");
    await page.click("#torDetails");
    await page.selectOption("#torCountry", "DE");
    await page.waitForFunction(() => route.selected === "DE");
    await page.click("#torDetails");
    await page.click("#torSwitch");
    await page.waitForFunction(() => route.phase !== "off");
    await page.evaluate(() => navigate("https://check.torproject.org/api/ip"));
    assert.equal(await page.evaluate(() => current.waiting), true);
    await connected();
    assert.equal(await check(), true);
    console.log("Site partition verified by Tor Project");
    await page.waitForFunction(
      () => (current.ready && !current.loading) || current.err,
      null,
      { timeout: 35000 },
    );
    assert.equal(
      await page.evaluate(() =>
        current.view.executeJavaScript(
          "JSON.parse(document.body.innerText).IsTor",
        ),
      ),
      true,
    );
    assert(
      await app.evaluate(({ webContents }) =>
        webContents
          .getAllWebContents()
          .some(
            (w) =>
              w.getType() === "webview" &&
              w.getWebRTCIPHandlingPolicy() === "disable_non_proxied_udp",
          ),
      ),
    );
    console.log("Webview verified by Tor Project and RTC policy OK");
    await page.click("#torDetails");
    assert.equal(
      await page.innerText("#torIP"),
      await page.evaluate(() => route.ip),
    );
    const stamp = await page.evaluate(() => route.checkedAt);
    await page.click('[data-a="torRefresh"]');
    await page.waitForFunction(
      (t) => route.checkedAt > t || route.phase === "failed",
      stamp,
      { timeout: 40000 },
    );
    await connected();
    await page.selectOption("#torCountry", "NL");
    await page.waitForFunction(() => route.selected === "NL");
    await connected();
    if (process.env.TOR_PREVIEW)
      await page.locator("aside").screenshot({
        path: process.env.TOR_PREVIEW,
      });
    await app.evaluate(
      (_, file) => {
        const proc = process
          ._getActiveHandles()
          .find((x) => x.spawnfile === file);
        if (!proc) throw Error("Missing test Tor process");
        proc.kill();
      },
      path.join(profile, "tor-client", "tor", "tor.exe"),
    );
    await phase("failed");
    assert.equal(
      await app.evaluate(async ({ session }) => {
        try {
          await session
            .fromPartition("persist:sites")
            .fetch("https://check.torproject.org/api/ip", {
              cache: "no-store",
            });
          return true;
        } catch {
          return false;
        }
      }),
      false,
    );
    console.log("Tor loss blocked traffic");
    await page.click('[data-a="torRetry"]');
    await page.waitForFunction(() => route.phase !== "failed");
    await connected();
    await page.click('[data-a="home"]');
    await app.close();
    await launch();
    await connected();
    assert.equal(await page.evaluate(() => route.selected), "NL");
    assert.equal(await check(), true);
    await page.click("#torSwitch");
    await phase("off");
    assert.equal(await page.evaluate(() => route.ip), undefined);
    await page.click("#torDetails");
    await page.selectOption("#torCountry", "auto");
    await page.waitForFunction(() => route.selected === "auto");
    assert.equal(await check(), false);
    await page.click("#torSwitch");
    await page.waitForFunction(() => route.phase !== "off");
    await page.click("#torSwitch");
    await phase("off");
    console.log("Restart and return to system route OK");
  } finally {
    await app?.close();
    fs.rmSync(profile, { recursive: true, force: true, maxRetries: 6 });
  }
})();
