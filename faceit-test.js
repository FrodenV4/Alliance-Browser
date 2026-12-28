const { _electron } = require("playwright-core"),
  fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os"),
  assert = require("node:assert/strict");
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "Alliance-match-"));
const server = "192.0.2.14:27015";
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
    page.setDefaultTimeout(4500);
    await page.waitForSelector(".tab");
    await app.evaluate(({ session, shell, dialog }) => {
      global.test = { dialogs: 0, links: [], response: 0 };
      shell.openExternal = async (link) => {
        global.test.links.push(link);
      };
      dialog.showMessageBox = async () => {
        global.test.dialogs++;
        return { response: global.test.response };
      };
      session
        .fromPartition("persist:sites")
        .protocol.handle(
          "https",
          () =>
            new Response(
              '<style>button,a{display:block;height:40px;width:200px}</style><button id="copy">Copy</button><a href="steam://connect/192.0.2.14:27015">Connect</a><button id="pop">Popup</button><button id="js">Location</button><a href="steam://run/730//+connect%20192.0.2.14:27015%3Bbad">Blocked</a><script>copy.onclick=async()=>{try{await navigator.clipboard.writeText("connect 192.0.2.14:27015");document.title="copied"}catch(e){document.title=e.name}};pop.onclick=()=>window.open("steam://rungame/730/76561202255233023/+connect%20192.0.2.14:27015");js.onclick=()=>location.href="steam://connect/192.0.2.14:27015/"</script>',
              { headers: { "Content-Type": "text/html" } },
            ),
        );
    });
    const go = async (href) => {
      await page.fill("#url", href);
      await page.press("#url", "Enter");
      await page.waitForFunction(
        (h) => current.ready && current.url === h && !current.loading,
        href,
      );
    };
    const click = async (i) => {
      await page.evaluate((i) => {
        current.view.focus();
        for (const type of ["mouseDown", "mouseUp"])
          current.view.sendInputEvent({
            type,
            x: 24,
            y: 24 + 40 * i,
            button: "left",
            clickCount: 1,
          });
      }, i);
      await page.waitForTimeout(280);
    };
    const result = () => app.evaluate(() => global.test);
    await go("https://www.faceit.com/test");
    for (const i of [1, 2, 3, 4]) await click(i);
    console.log(await result());
    assert.deepEqual(
      (await result()).links,
      Array(3).fill("steam://connect/" + server),
    );
    assert(await page.evaluate(() => !current.err && tabs.length === 1));
    if (process.env.TEST_CLIPBOARD === "yes") {
      await click(0);
      const status = await page.evaluate(() =>
        current.view.executeJavaScript("document.title"),
      );
      assert.equal(status, "copied");
      assert.equal(
        require("node:child_process")
          .execFileSync(
            "powershell.exe",
            [
              "-NoProfile",
              "-Command",
              "(Get-Clipboard -Raw) -eq 'connect 192.0.2.14:27015'",
            ],
            { windowsHide: true, encoding: "utf8" },
          )
          .trim(),
        "True",
      );
      assert(
        await page.evaluate(() =>
          current.view.executeJavaScript(
            "navigator.clipboard.readText().then(()=>false,()=>true)",
          ),
        ),
      );
      await app.evaluate(({ clipboard }) => {
        global.test.response = 1;
        clipboard.writeText("Alliance test marker");
      });
      await click(1);
      assert.equal(
        require("node:child_process")
          .execFileSync(
            "powershell.exe",
            [
              "-NoProfile",
              "-Command",
              "(Get-Clipboard -Raw) -eq 'connect 192.0.2.14:27015'",
            ],
            { windowsHide: true, encoding: "utf8" },
          )
          .trim(),
        "True",
      );
      console.log("Clipboard write and read protection OK");
    }
    await app.evaluate(() => {
      global.test.response = 2;
    });
    await click(1);
    const count = (await result()).dialogs;
    await go("https://www.faceit.com.example.test/test");
    await click(1);
    await click(2);
    assert.equal((await result()).dialogs, count);
    assert.equal((await result()).links.length, 3);
    console.log("Cancel, rejection and origin checks OK");
    if (process.env.TEST_CLIPBOARD === "yes") {
      await go("https://clipboard.example.test/test");
      await page.evaluate(() => current.view.focus());
      const run = (js) =>
        page.evaluate((js) => current.view.executeJavaScript(js), js);
      const blocked = () =>
        run(
          'navigator.clipboard.writeText("unexpected").then(()=>false,()=>true)',
        );
      assert(await blocked());
      await run(
        'copy.onclick = async () => {await navigator.clipboard.writeText("Alliance — пример 123"); document.title="done"}; void 0',
      );
      await click(0);
      assert.equal(await run("document.title"), "done");
      assert.equal(
        require("node:child_process")
          .execFileSync(
            "powershell.exe",
            [
              "-NoProfile",
              "-Command",
              "(Get-Clipboard -Raw) -ceq 'Alliance — пример 123'",
            ],
            { windowsHide: true, encoding: "utf8" },
          )
          .trim(),
        "True",
      );
      assert(
        await run("navigator.clipboard.readText().then(()=>false,()=>true)"),
      );
      await go("https://second.example.test/test");
      await page.evaluate(() => current.view.focus());
      assert(await blocked());
      await click(0);
      assert.equal(await run("document.title"), "copied");
      await page.waitForTimeout(5100);
      assert(await blocked());
      console.log(
        "Independent HTTPS origins, Unicode, navigation, expiry and read denial OK",
      );
    }
  } finally {
    await app?.close();
    fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
  }
})();
