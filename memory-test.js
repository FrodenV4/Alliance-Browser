const fs = require("node:fs"),
  path = require("node:path"),
  { _electron } = require("playwright-core"),
  http = require("node:http");
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const live = process.env.LIVE_TABS === "1";
const assert = require("node:assert/strict");
let loads = 0;
const server = http.createServer((req, res) => {
  if (/^\/\d+$/.test(req.url)) loads++;
  res.setHeader("content-type", "text/html");
  res.end(
    "<title>Memory</title><input><script>window.data=new Uint8Array(8*1024*1024).fill(42);window.token=crypto.randomUUID()</script>" +
      "<p>Example</p>".repeat(500),
  );
});
server.listen(0, "127.0.0.1", async () => {
  const profile = fs.mkdtempSync(
    path.join(require("os").tmpdir(), "Alliance-ram-"),
  );
  let app;
  try {
    if (process.env.MEMORY_MODE)
      fs.writeFileSync(
        path.join(profile, "memory-mode.txt"),
        process.env.MEMORY_MODE,
      );
    if (process.env.LISTS)
      fs.cpSync(process.env.LISTS, path.join(profile, "filters"), {
        recursive: true,
      });
    app = await _electron.launch({
      executablePath: path.resolve(
        process.env.ALLIANCE_OUT || "dist/Alliance",
        "Alliance.exe",
      ),
      env: { ...process.env, ALLIANCE_TEST_PROFILE: profile },
    });
    const page = await app.firstWindow();
    await page.waitForSelector(".tab");
    if (live)
      await page.evaluate(() => {
        localStorage.sleepDelay = "0";
      });
    const measure = async (label) => {
      await wait(1700);
      const samples = [];
      for (let i = 0; i < 5; i++) {
        samples.push(
          await app.evaluate(({ app }) => {
            const metrics = app.getAppMetrics(),
              totals = { private: 0, resident: 0 };
            for (const { type, memory } of metrics) {
              totals.private += memory.privateBytes;
              totals.resident += memory.workingSetSize;
              totals[type] = (totals[type] || 0) + memory.privateBytes;
            }
            return Object.fromEntries(
              Object.entries(totals).map(([k, v]) => [k, Math.round(v / 1024)]),
            );
          }),
        );
        await wait(200);
      }
      const medians = Object.fromEntries(
        Object.keys(samples[0]).map((k) => [
          k,
          samples.map((s) => s[k]).sort((a, b) => a - b)[2],
        ]),
      );
      console.log(
        label,
        JSON.stringify(medians),
        await page.locator("webview").count(),
        "views",
      );
    };
    await measure("idle");
    const base = "http://127.0.0.1:" + server.address().port;
    for (let i = 0; i < 10; i++) {
      await page.evaluate(
        ({ i, base }) =>
          i ? create(base + "/" + i) : navigate(base + "/" + i),
        {
          i,
          base:
            process.env.MIXED_SITES === "1"
              ? base.replace("127.0.0.1", "site" + i + ".localhost")
              : base,
        },
      );
      await page.waitForFunction(
        () => current.ready && !current.loading && current.title === "Memory",
      );
    }
    await page.evaluate(() =>
      tabs[0].view.executeJavaScript(
        "document.querySelector('input').value='draft'",
      ),
    );
    await page.evaluate(() =>
      tabs[1].view.executeJavaScript("scrollTo(0,600)"),
    );
    await measure("loaded");
    if (live) {
      const guests = await app.evaluate(({ webContents }) =>
        webContents
          .getAllWebContents()
          .filter((w) => w.getType() === "webview")
          .map((w) => w.getOSProcessId()),
      );
      console.log(
        new Set(guests).size,
        "site processes",
        await page.evaluate(() =>
          tabs[0].view.executeJavaScript(
            "[document.visibilityState,innerWidth,innerHeight]",
          ),
        ),
      );
    }
    if (live) {
      const identities = () =>
        page.evaluate(() =>
          Promise.all(
            tabs.map((t) =>
              t.view.executeJavaScript(
                "[window.token,window.data.length,window.data[8388607]]",
              ),
            ),
          ),
        );
      const ids = await identities();
      assert.equal(new Set(ids.map((x) => x[0])).size, 10);
      for (const [, size, last] of ids) {
        assert.equal(size, 8388608);
        assert.equal(last, 42);
      }
      for (let i = 0; i < 10; i++) {
        await page.evaluate((i) => select(tabs[i]), i);
        await wait(100);
      }
      await measure("switched");
      assert.deepEqual(await identities(), ids);
      assert.equal(loads, 10);
      assert.equal(
        await page.evaluate(() =>
          tabs[0].view.executeJavaScript(
            "document.querySelector('input').value",
          ),
        ),
        "draft",
      );
      assert.equal(
        await page.evaluate(() => tabs[1].view.executeJavaScript("scrollY")),
        600,
      );
      console.log("10 live tabs, zero reloads, draft and scroll preserved");
      return;
    }
    await page.evaluate(async () => {
      if (typeof sleepTabs === "function") {
        for (const t of tabs) t.lastUsed = Date.now() - 3600000;
        await sleepTabs();
      }
    });
    await measure("idle tabs");
    if (await page.evaluate(() => typeof sleepTabs === "function")) {
      assert.equal(await page.locator("webview").count(), 2);
      assert.equal(
        await page.evaluate(() =>
          tabs[0].view.executeJavaScript(
            "document.querySelector('input').value",
          ),
        ),
        "draft",
      );
      await page.evaluate(() => select(tabs[1]));
      await page.waitForFunction(
        () => current.ready && !current.loading && current.url.endsWith("/1"),
      );
      await wait(250);
      assert.equal(
        await page.evaluate(() => current.view.executeJavaScript("scrollY")),
        600,
      );
      console.log("draft, scroll and wake OK");
    }
  } finally {
    await app?.close();
    server.close();
    fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
  }
});
