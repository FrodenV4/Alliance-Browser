const { _electron } = require("playwright-core");
const fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path"),
  http = require("node:http"),
  assert = require("node:assert/strict");
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "Alliance-session-"));
let app, page;
const hits = [];
const server = http.createServer((req, res) => {
  hits.push(req.url);
  res.setHeader("Content-Type", "text/html");
  res.end("<title>Page " + req.url + "</title>");
});
async function launch() {
  app = await _electron.launch({
    executablePath: path.resolve(
      process.env.ALLIANCE_OUT || "dist/Alliance",
      "Alliance.exe",
    ),
    env: { ...process.env, ALLIANCE_TEST_PROFILE: profile },
  });
  page = await app.firstWindow();
  page.on("pageerror", console.error);
  page.setDefaultTimeout(6000);
  await page.waitForSelector(".tab");
}
const click = (a) => page.click('[data-a="' + a + '"]');
const status = () =>
  page.evaluate(() => [tabs.indexOf(current), ...tabs.map((t) => t.url)]);
async function restart() {
  const exit = app.waitForEvent("close");
  await click("close").catch((e) => {
    if (!page.isClosed()) throw e;
  });
  await exit;
  hits.length = 0;
  await launch();
}
async function settings() {
  await click("menu");
  await page.click('aside [data-a="custom"]');
}
server.listen(0, "127.0.0.1", async () => {
  try {
    const root = "http://127.0.0.1:" + server.address().port;
    await launch();
    await page.evaluate((root) => {
      create(root + "/one");
      create(root + "/two");
      create(root + "/gone");
    }, root);
    await page.waitForFunction(() => tabs.filter((t) => t.ready).length === 3);
    await click("closeTab:3");
    await click("tab:1");
    const first = await page.locator(".tab").first().boundingBox();
    const last = await page.locator(".tab").last().boundingBox();
    await page.mouse.move(last.x + 36, last.y + 15);
    await page.mouse.down();
    await page.mouse.move(first.x + 36, first.y + 15, { steps: 12 });
    await page.mouse.up();
    await page.click(".tab.active", { button: "right" });
    await click("tabSound");
    const expected = [2, root + "/two", "", root + "/one"];
    assert.deepEqual(await status(), expected);
    await restart();
    await page.waitForFunction(() => current.ready);
    assert.deepEqual(await status(), expected);
    assert(await page.evaluate(() => current.view.isAudioMuted()));
    assert(!hits.includes("/two"));
    await click("tab:0");
    await page.waitForFunction(() => current.ready);
    assert(hits.includes("/two"));
    console.log(
      "Order, selection, empty tab, closed tab exclusion, lazy loading OK",
    );
    await settings();
    await click("startup:blank");
    assert(await page.evaluate(() => localStorage.openTabs === undefined));
    await restart();
    assert.deepEqual(await status(), [0, ""]);
    await settings();
    await click("startup:site");
    await page.fill("#startSite", "javascript:alert(1)");
    await click("startSave");
    assert(await page.isVisible("#startSite"));
    await page.fill("#startSite", root + "/first");
    await click("startSave");
    await click("hide");
    await click("new");
    await restart();
    await page.waitForFunction(() => current.ready);
    assert.deepEqual(await status(), [0, root + "/first"]);
    assert(await page.evaluate(() => localStorage.openTabs === undefined));
    await settings();
    await click("startup:resume");
    await click("hide");
    await click("new");
    await restart();
    assert.deepEqual(await status(), [1, root + "/first", ""]);
    console.log("Blank, fixed page, URL validation and re-enabling restore OK");
  } catch (e) {
    console.error(e);
    process.exitCode = 1;
  } finally {
    await app?.close();
    server.close();
    fs.rmSync(profile, { recursive: true, force: true, maxRetries: 4 });
  }
});
