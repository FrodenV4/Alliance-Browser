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
        updates: path.resolve("dist/updates"),
      }),
    );
    app = await launch();
    let page = await app.firstWindow();
    await page.waitForSelector(".tab");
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
    assert.equal(await page.evaluate(() => state.accent), "#fabcde");
    console.log("Signed update applied after restart, profile preserved");
  } finally {
    await app?.close();
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 });
  }
})();
