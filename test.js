const { _electron } = require("playwright-core"),
  fs = require("fs"),
  path = require("path"),
  http = require("http"),
  assert = require("node:assert/strict");
const profile = fs.mkdtempSync(
  path.join(require("os").tmpdir(), "Alliance-test-"),
);
const server = http.createServer((req, res) => {
  if (req.url === "/favicon.ico" || req.url === "/logo.svg") {
    res.setHeader("Content-Type", "image/svg+xml");
    return res.end(
      '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><circle cx="16" cy="16" r="15" fill="' +
        (req.url === "/logo.svg" ? "orange" : "blue") +
        '"/></svg>',
    );
  }
  if (req.url === "/file") {
    res.setHeader("Content-Disposition", "attachment; filename=sample.txt");
    return res.end("Alliance");
  }
  res.setHeader("Content-Type", "text/html");
  res.end(
    '<title>Alliance Test</title><link rel="icon" href="/logo.svg"><a href="/two">Two</a><a target="_blank" href="/popup">Popup</a>',
  );
});
server.listen(0, "127.0.0.1", async () => {
  let app;
  try {
    const root = "http://127.0.0.1:" + server.address().port;
    app = await _electron.launch({
      ...(process.env.PACKAGED
        ? {
            executablePath: path.resolve(
              process.env.ALLIANCE_OUT || "dist/Alliance",
              "Alliance.exe",
            ),
          }
        : { args: ["."] }),
      env: { ...process.env, ALLIANCE_TEST_PROFILE: profile },
    });
    const page = await app.firstWindow();
    page.on("pageerror", console.error);
    page.on("console", (m) => {
      if (m.type() === "error") console.log(m.text());
    });
    page.setDefaultTimeout(5000);
    const click = (a) => page.click('[data-a="' + a + '"]');
    await page.waitForSelector(".tab");
    await page.waitForTimeout(800);
    await page.screenshot({ path: "preview.jpg", quality: 91 });

    await click("new");
    await click("new");
    const boxes = await page
      .locator(".tab")
      .evaluateAll((nodes) =>
        nodes.map((n) => n.getBoundingClientRect().x + 50),
      );
    await page.mouse.move(boxes[2], 23);
    await page.mouse.down();
    await page.mouse.move(boxes[0], 23, { steps: 16 });
    await page.mouse.up();
    assert(await page.evaluate(() => tabs.indexOf(current) === 0));
    await click("closeTab:2");
    await click("closeTab:1");
    await click("profile");
    await page.fill("#account", "demo@example.org");
    await click("prefer");
    await page.waitForFunction(() =>
      address("example query").includes("authuser=demo%40example.org"),
    );
    await click("forget");
    await click("hide");
    await click("custom");
    await click("scene:1");
    await page.waitForTimeout(2400);
    await page.screenshot({ path: "preview-aurora.jpg", quality: 92 });
    await click("scene:2");
    await click("scene:3");
    await click("scene:0");
    console.log("drag, scenes, profile OK");

    await click("theme:1");
    await click("toggle:clock");
    await click("hide");
    await page.click('[data-a="link:4"]', { button: "right" });
    const input = await page.locator("#name").boundingBox();
    await page.mouse.move(input.x + 110, input.y + 15);
    await page.mouse.down();
    await page.mouse.move(input.x - 140, input.y + 20, { steps: 12 });
    await page.mouse.up();
    await page.mouse.click(480, 380);
    await page.keyboard.press("Escape");
    assert(await page.isVisible("#linkEditor"));
    assert.equal(await page.inputValue("#name"), "Spotify");
    await click("delete:4");
    await click("cancelLink");
    assert.equal(await page.evaluate(() => state.links[4][0]), "Spotify");
    await click("add");
    await page.fill("#name", "FACEIT");
    await page.fill("#href", "https://www.faceit.com/");
    await click("submit:5");
    await page.waitForSelector('[data-a="link:5"] svg[fill="#FF5500"]');
    await page.evaluate(() => {
      current.url = "https://faceit.com/";
      drawTabs();
    });
    await page.waitForSelector('.tab i svg[fill="#FF5500"]');
    await page.evaluate(() => {
      current.url = "";
      drawTabs();
    });
    await page.click('[data-a="link:5"]', { button: "right" });
    console.log("drag outside, cancel, FACEIT quick link and tab OK");
    await page.fill("#name", "Test");
    await page.fill("#href", root);
    await click("submit:5");
    await page.waitForSelector('[data-a="link:5"] img');
    await page.reload();
    await page.waitForSelector(".tab");
    assert(await page.isHidden("#clock"));

    for (let j = 6; j < 10; j++) {
      await click("add");
      await page.fill("#name", "Quick " + j);
      await page.fill("#href", root + "/" + j);
      await click("submit:" + j);
    }
    const tiles = await page.locator("#links button").evaluateAll((nodes) =>
      nodes.map((n) => {
        let b = n.getBoundingClientRect();
        return [b.left + b.width / 2, b.top + b.height / 2];
      }),
    );
    assert(tiles[8][1] > tiles[0][1]);
    await page.mouse.move(...tiles[0]);
    await page.mouse.down();
    await page.mouse.move(...tiles[8], { steps: 13 });
    await page.mouse.up();
    assert.equal(await page.evaluate(() => state.links[8][0]), "YouTube");
    assert(await page.isVisible("#home"));
    await page.reload();
    await page.waitForSelector('[data-a="link:9"]');
    assert.equal(await page.evaluate(() => state.links[8][0]), "YouTube");

    await page.waitForTimeout(800);
    await page.screenshot({ path: "preview-grid.jpg", quality: 92 });
    await page.evaluate(() => {
      for (let i = 0; i < 160; i++)
        state.links.push(["Link " + i, "https://github.com/" + i]);
      drawLinks();
    });
    const gridBounds = await page.locator("#links").boundingBox();
    const first = await page.locator('[data-a="link:0"]').boundingBox();
    await page.mouse.move(
      first.x + first.width / 2,
      first.y + first.height / 2,
    );
    await page.mouse.down();
    await page.mouse.move(
      gridBounds.x + 200,
      gridBounds.y + gridBounds.height - 6,
      { steps: 8 },
    );
    await page.waitForFunction(
      () => document.querySelector("#links").scrollTop > 100,
    );
    await page.mouse.up();
    assert(
      await page.evaluate(
        () =>
          state.links.indexOf(state.links.find((l) => l[0] === "Telegram")) > 9,
      ),
    );
    await page.evaluate(() => {
      state.links = state.links.filter((l) => !l[0].startsWith("Link "));
      const i = state.links.findIndex((l) => l[0] === "Telegram");
      state.links.unshift(...state.links.splice(i, 1));
      save();
      drawLinks();
      document.querySelector("#links").scrollTop = 0;
    });
    await page.fill("#q", "quick 9");
    await page.waitForSelector("#suggest button");
    await page.press("#q", "Tab");
    assert.equal(await page.inputValue("#q"), root + "/9");
    await page.fill("#url", "youtube");
    await page.press("#url", "ArrowDown");
    await page.press("#url", "Tab");
    assert.equal(await page.inputValue("#url"), "https://www.youtube.com/");
    console.log("multi-row, reorder, persistence and autocomplete OK");
    await page.fill("#q", root);
    await page.press("#q", "Enter");
    await page.waitForFunction(
      () => current.title === "Alliance Test" && current.ready,
    );
    await page.waitForSelector(".tab i img");
    await page.waitForFunction(() =>
      atob(document.querySelector(".tab i img").src.split(",")[1]).includes(
        "orange",
      ),
    );
    console.log("navigation and custom page favicon OK");
    await click("star");
    await page.evaluate(() =>
      ["mouseDown", "mouseUp"].forEach((type) =>
        current.view.sendInputEvent({
          type,
          x: 15,
          y: 15,
          button: "left",
          clickCount: 1,
        }),
      ),
    );
    await page.waitForFunction(() => current.url.endsWith("/two"));
    await click("back");
    await page.waitForFunction(() => current.url.endsWith("/"));
    await click("next");
    await page.waitForFunction(() => current.url.endsWith("/two"));
    await click("home");
    await click("next");
    await page.evaluate(() =>
      current.view.executeJavaScript(
        "document.querySelectorAll('a')[1].click()",
      ),
    );
    await page.waitForFunction(
      () =>
        tabs.length === 2 && current.url.endsWith("/popup") && current.ready,
    );
    await page.evaluate(() =>
      current.view.sendInputEvent({
        type: "keyDown",
        keyCode: "W",
        modifiers: ["control"],
      }),
    );
    await page.waitForFunction(() => tabs.length === 1);
    await page.evaluate(() =>
      current.view.sendInputEvent({
        type: "keyDown",
        keyCode: "T",
        modifiers: ["control", "shift"],
      }),
    );
    await page.waitForFunction(() => tabs.length === 2);
    await click("history");
    await page.waitForSelector(".record");
    await click("hide");
    await click("menu");
    await click("marks");
    await click("visit:0");
    await page.waitForFunction(() => current.url.endsWith("/"));
    console.log("history, settings, bookmarks, popup, keyboard and restore OK");
    await page.fill("#url", root + "/address");
    await page.press("#url", "Enter");
    await page.waitForFunction(
      () => current.url.endsWith("/address") && !current.loading,
    );
    assert.equal(
      await page.evaluate(() =>
        current.view.executeJavaScript("typeof require + typeof desktop"),
      ),
      "undefinedundefined",
    );
    console.log("address and isolation OK");
    const file = path.join(profile, "sample.txt");
    await app.evaluate(({ session }, file) => {
      session
        .fromPartition("persist:sites")
        .once("will-download", (_, item) => item.setSavePath(file));
    }, file);
    await page.evaluate(() =>
      current.view.executeJavaScript("location.href='/file'"),
    );
    await page.waitForFunction(() => downloads[0]?.status === "completed");
    assert.equal(fs.readFileSync(file, "utf8"), "Alliance");
    console.log("download OK");

    await app.evaluate(({ session, dialog }, dir) => {
      dialog.showOpenDialog = async () => ({ filePaths: [dir] });
      dialog.showMessageBox = async () => ({ response: 1 });
      session
        .fromPartition("persist:sites")
        .protocol.handle(
          "https",
          (req) =>
            new Response(
              "<title>Test Vault</title><form onsubmit='return false'><input type=email><input type=password><button type=submit>Log in</button></form><form><input autocomplete=given-name><input type=tel></form>",
              { headers: { "Content-Type": "text/html" } },
            ),
        );
    }, profile);
    fs.writeFileSync(
      path.join(profile, "manifest.json"),
      JSON.stringify({
        name: "Test Extension",
        version: "1.0",
        manifest_version: 3,
        content_scripts: [
          { matches: ["https://example.test/*"], js: ["hello.js"] },
        ],
      }),
    );
    fs.writeFileSync(
      path.join(profile, "hello.js"),
      "document.title='Extension works'",
    );
    await click("extensions");
    await click("extension");
    await page.waitForFunction(() => settingsInfo.extensions.length === 1);
    await click("hide");
    await page.fill("#url", "https://example.test/");
    await page.press("#url", "Enter");
    await page.waitForFunction(
      () => current.title === "Extension works" && !current.loading,
    );
    await click("vault");
    await page.fill("#login", "demo@example.test");
    await click("generate");
    const password = await page.inputValue("#password");
    await click("savePass");
    await click("fillPass:0");
    await page.waitForFunction(() => !menu);
    assert.equal(
      await page.evaluate(() =>
        current.view.executeJavaScript(
          "document.querySelector('input[type=password]').value",
        ),
      ),
      password,
    );
    assert(
      !fs.readFileSync(path.join(profile, "vault.bin")).includes(password),
    );

    const guest = (code) =>
      page.evaluate((code) => current.view.executeJavaScript(code), code);
    await guest(
      "document.querySelectorAll('input').forEach(n=>n.value='');document.querySelector('input').focus()",
    );
    await page.waitForSelector("#suggest button");
    await page.click("#suggest button");
    await page.waitForFunction(() =>
      current.view.executeJavaScript(
        "!!document.querySelector('input[type=password]').value",
      ),
    );
    await click("menu");
    await click("contact");
    await page.fill('[data-contact="given-name"]', "Test");
    await page.fill('[data-contact="tel"]', "12345");
    await click("saveContact");
    await page.waitForFunction(() => !menu);
    await guest("document.querySelector('input[autocomplete]').focus()");
    await page.waitForSelector("#suggest button");
    await page.click("#suggest button");
    await page.waitForFunction(() =>
      current.view.executeJavaScript(
        "document.querySelector('input[type=tel]').value==='12345'",
      ),
    );
    assert(
      !fs.readFileSync(path.join(profile, "contact.bin")).includes("12345"),
    );

    console.log("password and contact suggestions OK");
    const submitLogin = async (value) => {
      const xy = await guest(
        "document.querySelector('input[type=email]').value='new@example.test';document.querySelector('input[type=password]').value=" +
          JSON.stringify(value) +
          ";(()=>{const b=document.querySelector('button').getBoundingClientRect();return [b.left+5,b.top+5]})()",
      );
      await page.evaluate(([x, y]) => {
        current.view.focus();
        for (const type of ["mouseDown", "mouseUp"])
          current.view.sendInputEvent({
            type,
            x: Math.round(x),
            y: Math.round(y),
            button: "left",
            clickCount: 1,
          });
      }, xy);
    };
    await submitLogin("test-value-one");
    await page.waitForSelector("#passwordOffer");
    assert.equal(await page.innerText("#acceptOffer"), "Сохранить");
    await page.click("#declineOffer");
    await page.waitForFunction(() => !current.offer);
    assert.equal(
      await page.evaluate(async () => (await request("list")).length),
      1,
    );
    await submitLogin("test-value-one");
    await page.click("#acceptOffer");
    await page.waitForFunction(
      async () => (await request("list")).length === 2 && !current.offer,
    );
    await submitLogin("test-value-one");
    await page.waitForTimeout(350);
    assert(await page.isHidden("#passwordOffer"));
    await submitLogin("test-value-two");
    await page.waitForSelector("#passwordOffer");
    assert.equal(await page.innerText("#acceptOffer"), "Обновить");
    await page.click("#acceptOffer");
    await page.waitForFunction(() => !current.offer);
    await guest("document.querySelector('input[type=password]').value=''");
    await click("vault");
    await click("fillPass:1");
    await page.waitForFunction(() => !menu);
    assert.equal(
      await guest("document.querySelector('input[type=password]').value"),
      "test-value-two",
    );
    assert(
      !fs
        .readFileSync(path.join(profile, "vault.bin"))
        .includes("test-value-two"),
    );
    console.log("decline, save, unchanged, update and re-fill OK");
    await click("extensions");
    await click("switchExt:0");
    await page.waitForFunction(() => !settingsInfo.extensions[0].enabled);
    await click("removeExt:0");
    await page.waitForFunction(() => !settingsInfo.extensions.length);
    await click("hide");
    console.log("extension and vault OK");
    await app.evaluate(({ session }) =>
      session.fromPartition("persist:sites").protocol.unhandle("https"),
    );

    await click("menu");
    await click("cloud");
    await click("folder");
    await page.waitForFunction(() => !!syncTime);
    const sync = require("./sync"),
      id = require("node:crypto").randomUUID();
    const two = await sync(
      profile,
      id,
      { theme: 3, marks: [{ url: "https://example.net/", title: "Second" }] },
      true,
    );
    assert.equal(two.theme, 1);
    assert.equal(two.links.length, 10);
    assert.equal(two.links[8][0], "YouTube");
    assert.equal(two.marks.length, 2);
    two.marks = two.marks.filter((x) => x.title === "Second");
    two.theme = 5;
    await sync(profile, id, two, false);
    await page.evaluate(() => syncNow());
    assert(
      await page.evaluate(
        () =>
          state.theme === 5 &&
          state.marks.length === 1 &&
          state.marks[0].title === "Second",
      ),
    );
    await click("stopSync");
    await page.waitForFunction(() => !settingsInfo.folder);
    await click("hide");
    console.log("sync and deletion OK");
    if (fs.existsSync("dist/updates/alliance.json")) {
      const original = fs.readFileSync("dist/updates/alliance.json", "utf8"),
        file = path.join(profile, "alliance.json");
      fs.writeFileSync(file, original);
      await click("menu");
      await click("updatesPanel");
      await click("updates");
      await page.waitForFunction(() =>
        settingsInfo.status.includes("последняя"),
      );
      const bad = JSON.parse(original);
      bad.payload += " ";
      fs.writeFileSync(file, JSON.stringify(bad));
      await click("check");
      await page.waitForFunction(() => settingsInfo.status.includes("неверна"));
      await click("hide");
      console.log("signature verification OK");
    }
    if (process.env.ONLINE) {
      await page.fill("#url", "https://example.org/");
      await page.press("#url", "Enter");
      await page.waitForFunction(
        () => current.title === "Example Domain" || current.err,
        null,
        { timeout: 15000 },
      );
      assert.equal(await page.evaluate(() => current.err), "");
      console.log("HTTPS OK");
    }
  } catch (e) {
    console.error(e);
    process.exitCode = 1;
  } finally {
    await app?.close();
    server.close();
    fs.rmSync(profile, { recursive: true, force: true, maxRetries: 3 });
  }
});
