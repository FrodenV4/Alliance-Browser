const { _electron } = require("playwright-core"),
  fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os"),
  assert = require("node:assert/strict");
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "Alliance-store-"));
(async () => {
  let app;
  try {
    app = await _electron.launch({
      ...(process.env.PACKAGED
        ? { executablePath: path.resolve("dist/Alliance/Alliance.exe") }
        : { args: ["."] }),
      env: { ...process.env, ALLIANCE_TEST_PROFILE: profile },
    });
    const page = await app.firstWindow();
    page.setDefaultTimeout(6000);
    page.on("pageerror", (e) => console.log(e.message));
    await page.waitForSelector(".tab");
    await app.evaluate(({ session, shell, dialog }) => {
      global.calls = [];
      shell.openExternal = async (url) => {
        global.calls.push(url);
      };
      dialog.showMessageBox = async (w, o) => ({
        response: o.buttons[0] === "Отмена" ? 1 : 0,
      });
      session
        .fromPartition("persist:sites")
        .protocol.handle(
          "https",
          () =>
            new Response(
              '<style>a{display:block;height:40px}</style><a href="tg://join?invite=Test_group">join</a><a href="https://t.me/AllianceExample/25">group</a><a href="tg://proxy?server=invalid">unsupported</a><a href="https://t.me/+Test_group" target="_blank">popup</a>',
              { headers: { "Content-Type": "text/html" } },
            ),
        );
    });
    const go = async (url) => {
      await page.fill("#url", url);
      await page.press("#url", "Enter");
      await page.waitForFunction(
        (url) => current.url === url && current.ready && !current.loading,
        url,
      );
    };
    const click = (a) => page.click('[data-a="' + a + '"]');
    const guest = (js) =>
      page.evaluate((js) => current.view.executeJavaScript(js), js);
    const tap = async (n) => {
      await page.evaluate((n) => {
        current.view.focus();
        for (const type of ["mouseDown", "mouseUp"])
          current.view.sendInputEvent({
            type,
            x: 18,
            y: 24 + n * 40,
            button: "left",
            clickCount: 1,
          });
      }, n);
      await page.waitForTimeout(450);
    };
    await go("https://funpay.com/");
    await page.click(".tab", { button: "right" });
    await click("tabSound");
    assert(await page.evaluate(() => current.view.isAudioMuted()));
    await page.click(".tab", { button: "right" });
    await click("tabCopy");
    await page.waitForFunction(
      () => tabs.length === 2 && current.ready && !current.loading,
    );
    assert(
      await page.evaluate(
        () =>
          current === tabs[1] &&
          current.view.isAudioMuted() &&
          current.url === tabs[0].url,
      ),
    );
    await click("muteTab:0");
    assert(
      await page.evaluate(
        () => !tabs[0].view.isAudioMuted() && current.view.isAudioMuted(),
      ),
    );
    console.log("Tab mute and duplicate OK");
    await click("extensions");
    await click("darkSite");
    await page.waitForFunction(() => settingsInfo.darkSites?.length);
    const filter = "getComputedStyle(document.documentElement).filter";
    assert.match(await guest(filter), /invert/);
    await click("darkSite");
    await page.waitForFunction(() => !settingsInfo.darkSites.length);
    assert.equal(await guest(filter), "none");
    await click("hide");
    console.log("Dark site OK");
    await tap(2);
    await tap(0);
    await tap(1);
    await page.click("#appAction");
    await tap(3);
    const results = await app.evaluate(() => global.calls);
    console.log(results);
    assert.deepEqual(results, [
      "tg://join?invite=Test_group",
      "tg://resolve?domain=AllianceExample&post=25",
      "tg://resolve?domain=AllianceExample&post=25",
      "tg://join?invite=Test_group",
    ]);
    if (process.env.TEST_STORE) {
      await click("extensions");
      await click("repeek");
      await page.waitForSelector("#storeAction:visible");
      await page.click("#storeAction");
      await page.waitForFunction(
        () => !document.querySelector("#storeAction").disabled,
        null,
        { timeout: 72000 },
      );
      console.log(await page.textContent("#toast"));
      assert(
        await page.evaluate(
          () =>
            settingsInfo.extensions[0]?.id ===
            "mokknliiomknodkdmpcellamkopbdmao",
        ),
      );
      await click("popupExt:0");
      await page.waitForTimeout(900);
      assert(
        await app.evaluate(({ BrowserWindow }) =>
          BrowserWindow.getAllWindows().some((w) =>
            w.webContents
              .getURL()
              .startsWith(
                "chrome-extension://mokknliiomknodkdmpcellamkopbdmao/",
              ),
          ),
        ),
      );
      await app.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows()
          .find((w) => w.webContents.getURL().startsWith("chrome-extension:"))
          .close(),
      );
      await go("https://www.faceit.com/test");
      await page.waitForTimeout(450);
      assert(
        await guest(
          "Array.from(document.fonts).some(f=>f.family.includes('Geist'))",
        ),
        "Repeek styles missing",
      );
      console.log("Repeek content styles loaded in FACEIT document");
      await click("extensions");
      await click("removeExt:0");
      await page.waitForFunction(() => !settingsInfo.extensions.length);
      console.log("Store install, popup and removal OK");
    }
  } finally {
    await app?.close();
    fs.rmSync(profile, { force: true, recursive: true, maxRetries: 5 });
  }
})();
