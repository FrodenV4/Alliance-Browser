const fs = require("node:fs"),
  path = require("node:path"),
  { _electron } = require("playwright-core"),
  http = require("node:http");
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const server = http.createServer((req, res) => {
  res.setHeader("content-type", "text/html");
  res.end(
    "<title>Memory</title><input><script>window.data=new Uint8Array(8*1024*1024).fill(42)</script>" +
      "<p>Example</p>".repeat(500),
  );
});
server.listen(0, "127.0.0.1", async () => {
  const profile = fs.mkdtempSync(
    path.join(require("os").tmpdir(), "Alliance-ram-"),
  );
  let app;
  try {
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
    const measure = async (label) => {
      await wait(1700);
      const samples = [];
      for (let i = 0; i < 5; i++) {
        samples.push(
          await app.evaluate(({ app }) =>
            Math.round(
              app
                .getAppMetrics()
                .reduce((sum, p) => sum + p.memory.privateBytes, 0) / 1024,
            ),
          ),
        );
        await wait(200);
      }
      console.log(
        label,
        samples.sort((a, b) => a - b)[2],
        "MiB",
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
        { i, base },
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
    await page.evaluate(async () => {
      if (typeof sleepTabs === "function") {
        for (const t of tabs) t.lastUsed = Date.now() - 3600000;
        await sleepTabs();
      }
    });
    await measure("idle tabs");
    if (await page.evaluate(() => typeof sleepTabs === "function")) {
      const assert = require("node:assert/strict");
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
