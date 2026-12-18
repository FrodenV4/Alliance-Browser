// Test upgrade and restart using a disposable, older package with the same launcher.
const fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict");
const root = fs.mkdtempSync(
  path.join(require("node:os").tmpdir(), "Alliance-upgrade-"),
);
const profile = path.join(root, "profile"),
  dir = path.join(root, "Alliance");
const launch = () =>
  require("playwright-core")._electron.launch({
    executablePath: path.join(dir, "Alliance.exe"),
    env: { ...process.env, ALLIANCE_TEST_PROFILE: profile },
  });

async function githubTest(app, page) {
  const repo = "https://github.com/FrodenV4/Alliance-Browser";
  const version = require("./package.json").version;
  const signed = fs.readFileSync("dist/updates/alliance.json", "utf8");
  let tag = null,
    body = signed,
    downloads = 0;
  const server = require("node:http").createServer((req, res) => {
    if (!tag) res.writeHead(404);
    else if (req.url.endsWith("/latest"))
      res.writeHead(302, { Location: repo + "/releases/tag/v" + tag });
    else if (req.url.endsWith("/alliance.json")) {
      downloads++;
      res.writeHead(302, {
        Location: "https://release-assets.githubusercontent.com/test",
      });
    } else if (req.url === "/test") return res.end(body);
    else res.writeHead(400);
    res.end();
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    // Route only test release traffic to loopback. Keep Electron redirects and signature verification.
    await app.evaluate(({ net, session }, port) => {
      const original = net.request.bind(net);
      net.request = (options) => {
        const url = new URL(options.url);
        const cdn = url.hostname === "release-assets.githubusercontent.com";
        if (
          options.session !== session.fromPartition("persist:sites") ||
          options.credentials !== (cdn ? "omit" : "include")
        )
          throw Error("session");
        return original({
          ...options,
          url: "http://127.0.0.1:" + port + url.pathname,
        });
      };
    }, server.address().port);
    const check = () => page.evaluate(() => request("check"));
    assert.equal((await check()).phase, "auth");
    tag = "0.1.8";
    assert.equal((await check()).phase, "current");
    tag = version;
    assert.equal((await check()).phase, "available");
    await page.click('#updateCard [data-a="later"]', { timeout: 4000 });
    assert.equal(await page.isVisible("#updateCard"), false);
    assert.equal(downloads, 0);
    await page.click('[data-a="menu"]');
    await page.click('aside [data-a="updatesPanel"]');
    body = JSON.stringify({ ...JSON.parse(signed), signature: "AA==" });
    await page.click('aside [data-a="installUpdate"]', { timeout: 4000 });
    await page.waitForFunction(() => settingsInfo.phase === "error", null, {
      timeout: 5000,
    });
    assert.equal(downloads, 1);
    assert.equal(
      fs.existsSync(path.join(profile, "alliance-update.json")),
      false,
    );
    body = signed;
    await page.click('aside [data-a="installUpdate"]');
    await page.waitForSelector('[data-a="restartUpdate"]', { timeout: 5000 });
    assert.equal(
      fs.readFileSync(path.join(profile, "alliance-update.json"), "utf8"),
      signed,
    );
    console.log("GitHub release simulation passed");
  } finally {
    server.close();
  }
}
(async () => {
  let app;
  try {
    fs.mkdirSync(profile);
    fs.cpSync(process.env.ALLIANCE_OUT || "dist/Alliance", dir, {
      recursive: true,
    });
    const file = path.join(dir, "resources/app/package.json");
    fs.writeFileSync(
      file,
      JSON.stringify({ ...require("./package.json"), version: "0.1.9" }),
    );
    fs.writeFileSync(
      path.join(profile, "features.json"),
      JSON.stringify({
        id: crypto.randomUUID(),
        extensions: [],
        updates: process.env.TEST_GITHUB
          ? undefined
          : path.resolve("dist/updates"),
      }),
    );
    app = await launch();
    let page = await app.firstWindow();
    await page.waitForSelector(".tab");
    if (process.env.TEST_GITHUB) await githubTest(app, page);
    else
      await page.waitForFunction(
        async () =>
          (await desktop.request("info")).value.status.includes("готова"),
        null,
        { timeout: 7000 },
      );
    await page.evaluate(() => {
      state.accent = "#fabcde";
      save();
    });
    await app.close();
    app = await launch();
    page = await app.firstWindow();
    await page.waitForSelector(".tab");
    await page.waitForFunction(
      (version) => settingsInfo.version === version,
      require("./package.json").version,
      {
        timeout: 7000,
      },
    );
    assert.equal(
      page.url(),
      require("node:url").pathToFileURL(
        path.join(
          profile,
          "versions",
          require("./package.json").version,
          "index.html",
        ),
      ).href,
    );
    assert.equal(await page.evaluate(() => state.accent), "#fabcde");
    console.log("Signed update applied after restart, profile preserved");
  } finally {
    await app?.close();
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 });
  }
})();
