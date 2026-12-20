const fs = require("node:fs"),
  path = require("node:path"),
  http = require("node:http"),
  assert = require("node:assert/strict");
const profile = fs.mkdtempSync(
  path.join(require("os").tmpdir(), "Alliance-filter-"),
);
const received = [];
const server = http.createServer((req, res) => {
  received.push(req.url);
  res.setHeader("Cache-Control", "no-store");
  if (req.url === "/download") {
    res.setHeader("Content-Disposition", "attachment; filename=test.exe");
    return res.end("inert text");
  }
  if (req.url.endsWith(".js")) {
    res.setHeader("Content-Type", "application/javascript");
    return res.end("window.loaded=true");
  }
  res.setHeader("Content-Type", "text/html");
  res.end(
    '<title>Filter</title><div class="ad-banner">ad</div><script src="/pagead/banner.js"></script><p>article</p>',
  );
});
server.listen(0, "127.0.0.1", async () => {
  let app;
  try {
    const base = "http://127.0.0.1:" + server.address().port;
    const dir = path.join(profile, "filters");
    fs.mkdirSync(dir);
    for (const [n, d] of [
      ["light", "tracker.localhost"],
      ["tif.mini", "risk.localhost"],
    ])
      fs.writeFileSync(
        path.join(dir, n + ".txt"),
        "# Title: HaGeZi test fixture\n" +
          d +
          "\n" +
          Array.from({ length: 10001 }, (_, i) => i + ".example.invalid").join(
            "\n",
          ),
      );
    const launch = () =>
      require("playwright-core")._electron.launch({
        ...(process.env.PACKAGED
          ? { executablePath: path.resolve("dist/Alliance/Alliance.exe") }
          : { args: ["."] }),
        env: { ...process.env, ALLIANCE_TEST_PROFILE: profile },
      });
    app = await launch();
    const page = await app.firstWindow();
    page.on("pageerror", console.error);
    page.setDefaultTimeout(6000);
    const click = (a) => page.click('[data-a="' + a + '"]');
    await page.waitForSelector(".tab");
    await page.waitForFunction(
      () => document.querySelector("canvas").width > 320,
    );
    await page.evaluate((u) => navigate(u), base);
    await page.waitForFunction(() => current.ready && !current.loading);
    const hidden = () =>
      page.evaluate(() =>
        current.view.executeJavaScript(
          "getComputedStyle(document.querySelector('.ad-banner')).display",
        ),
      );
    assert.equal(await hidden(), "none");
    assert(!received.includes("/pagead/banner.js"));
    await app.evaluate(({ dialog }) => {
      dialog.showMessageBoxSync = (_, opts) => {
        dialog.warning = opts.detail;
        return 0;
      };
    });
    await page.evaluate(() =>
      current.view.executeJavaScript("location.href='/download'"),
    );
    for (
      let i = 0;
      i < 30 && !(await app.evaluate(({ dialog }) => dialog.warning));
      i++
    )
      await page.waitForTimeout(100);
    assert.match(
      await app.evaluate(({ dialog }) => dialog.warning),
      /test\.exe/,
    );
    assert.equal(await page.evaluate(() => downloads.length), 0);
    function locationString(host) {
      return base.replace("127.0.0.1", host) + "/test.js";
    }
    async function testHost(name) {
      return page.evaluate(
        (url) =>
          current.view.executeJavaScript(
            "fetch(" +
              JSON.stringify(url) +
              ",{mode:'no-cors'}).then(()=>true,()=>false)",
          ),
        locationString(name),
      );
    }
    assert.equal(await testHost("sub.tracker.localhost"), false);
    assert.equal(await testHost("sub.risk.localhost"), false);
    await click("guard");
    await page.waitForSelector(".guard-stats");
    await page.waitForFunction(
      () => document.querySelector("canvas").width === 320,
    );
    await page.waitForSelector(
      '[data-a="guard:mode:balanced"][aria-pressed=true]',
    );
    await click("guard:mode:compact");
    await page.waitForSelector(".mode-notice");
    assert.equal(
      fs.readFileSync(path.join(profile, "memory-mode.txt"), "utf8"),
      "compact",
    );
    assert.deepEqual(await page.locator(".guard-stats b").allTextContents(), [
      "2",
      "1",
    ]);
    if (process.env.PREVIEW) {
      await page.waitForTimeout(300);
      await page.screenshot({
        path: process.env.PREVIEW,
        clip: { x: 1010, y: 30, width: 390, height: 760 },
      });
    }
    await click("guard:toggle");
    await page.click('aside [data-a="reload"]');
    await page.waitForFunction(
      async () =>
        !current.loading &&
        (await current.view.executeJavaScript("!!window.loaded")),
    );
    assert.equal(await hidden(), "block");
    assert.equal(
      await page.evaluate(() =>
        current.view.executeJavaScript("window.loaded"),
      ),
      true,
    );
    assert.equal(await testHost("sub.risk.localhost"), false);
    assert.equal(await testHost("sub.tracker.localhost"), true);
    await page.evaluate(
      (url) => navigate(url),
      locationString("sub.risk.localhost"),
    );
    await page.waitForFunction(() => current.err);
    assert((await page.innerText("#error")).includes("Alliance"));
    await page.evaluate(
      (url) => create(url),
      locationString("sub.risk.localhost"),
    );
    await page.waitForFunction(() => current.err);
    console.log("Filtered requests, CSS, exceptions, threat navigation OK");
    await click("new");
    await page.waitForFunction(
      () => document.querySelector("canvas").width > 320,
    );
    await app.close();
    app = await launch();
    const next = await app.firstWindow();
    await next.waitForSelector(".tab");
    assert.equal(
      await next.evaluate(
        async () => (await desktop.guard({ action: "info" })).runningMode,
      ),
      "compact",
    );
    await next.click('[data-a="guard"]');
    await next.click('[data-a="guard:mode:standard"]');
    await next.waitForSelector(".mode-notice");
    await app.close();
    app = await launch();
    assert.equal(
      await app.evaluate(
        ({ app }) =>
          app.commandLine.hasSwitch("process-per-site") ||
          app.commandLine.hasSwitch("enable-low-end-device-mode"),
      ),
      false,
    );
    console.log("Landscape restore and memory mode restart OK");
  } finally {
    await app?.close();
    server.close();
    fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
  }
});
