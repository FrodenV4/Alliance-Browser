const { _electron } = require("playwright-core"),
  fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict");
const profile = fs.mkdtempSync(
  path.join(require("os").tmpdir(), "Alliance-site-"),
);
(async () => {
  let app;
  try {
    app = await _electron.launch({
      ...(process.env.PACKAGED
        ? {
            executablePath: path.resolve("dist/Alliance/Alliance.exe"),
            args: ["--use-fake-device-for-media-stream"],
          }
        : { args: [".", "--use-fake-device-for-media-stream"] }),
      env: { ...process.env, ALLIANCE_TEST_PROFILE: profile },
    });
    const page = await app.firstWindow();
    page.setDefaultTimeout(4500);
    page.on("pageerror", console.error);
    await page.waitForSelector(".tab");
    await app.evaluate(async ({ session, dialog }) => {
      dialog.prompts = [];
      dialog.showMessageBox = async (_, opts) => {
        dialog.prompts.push(opts.detail);
        return { response: dialog.answer || 0 };
      };
      const sites = session.fromPartition("persist:sites");
      for (const protocol of ["https", "http"])
        sites.protocol.handle(
          protocol,
          (req) =>
            new Response(
              new URL(req.url).pathname === "/verify"
                ? `<script>onmessage=async()=>{const status=await navigator.permissions.query({name:"camera"});
            const result=await navigator.mediaDevices.getUserMedia({video:true}).then(s=>{s.getTracks().forEach(t=>t.stop());return "ok"},e=>e.name)
            parent.postMessage([status.state,result],"*")}</script>`
                : "<title>Test Page</title>",
              {
                headers: { "Content-Type": "text/html" },
              },
            ),
        );
      for (const url of ["https://example.com/", "https://other.test/"])
        await sites.cookies.set({ url, name: "site", value: "1" });
    });
    const click = (a) => page.click('[data-a="' + a + '"]');
    const open = async (url) => {
      await page.fill("#url", url);
      await page.press("#url", "Enter");
      await page.waitForFunction(
        (url) => current.url === url && current.ready && !current.loading,
        url,
      );
      await click("site");
      await page.waitForSelector("aside.site-panel");
    };
    await open("https://example.com/");
    await page.waitForTimeout(300);
    if (process.env.SITE_PREVIEW)
      await page.screenshot({
        path: process.env.SITE_PREVIEW,
        clip: { x: 10, y: 40, width: 535, height: 465 },
      });
    await click("site:set:video:allow");
    await page.waitForSelector(
      "aside.site-panel [role=switch][aria-checked=true]",
    );
    const rules = () =>
      JSON.parse(
        fs.readFileSync(path.join(profile, "site-permissions.json"), "utf8"),
      );
    assert.equal(rules()["https://example.com"].video, "allow");
    const video = async () => {
      await page.click("webview");
      return page.evaluate(() =>
        current.view.executeJavaScript(
          "navigator.mediaDevices.getUserMedia({video:true}).then(stream=>{stream.getTracks().forEach(track=>track.stop());return 'ok'},err=>err.name)",
        ),
      );
    };
    assert.equal(await video(), "ok");
    const frameVideo = (origin, allow = true) =>
      page.evaluate(
        ({ origin, allow }) =>
          current.view.executeJavaScript(`
      new Promise(resolve=>{
        const frame=document.createElement("iframe");
        if(${allow})frame.allow="camera";
        frame.src="${origin}/verify";
        window.addEventListener("message",e=>{frame.remove();resolve(e.data)},{once:true});
        frame.onload=()=>frame.contentWindow.postMessage("video","*");
        document.body.append(frame)
      })`),
        { origin, allow },
      );
    assert.deepEqual(await frameVideo("https://example.com"), [
      "granted",
      "ok",
    ]);
    assert.deepEqual(await frameVideo("https://id.test"), [
      "denied",
      "NotAllowedError",
    ]);
    const prompts = await app.evaluate(({ dialog }) => {
      dialog.answer = 1;
      return dialog.prompts;
    });
    assert.equal(prompts.length, 1);
    assert(
      prompts[0].includes("https://id.test") &&
        prompts[0].includes("https://example.com"),
    );
    assert.equal(
      (await frameVideo("https://id.test", false))[1],
      "NotAllowedError",
    );
    assert.equal((await frameVideo("https://id.test"))[1], "ok");
    assert.deepEqual(await frameVideo("https://id.test"), ["granted", "ok"]);
    assert.equal(await app.evaluate(({ dialog }) => dialog.prompts.length), 2);
    await page.evaluate(() =>
      current.view.executeJavaScript(`
      new Promise(resolve=>{
        const f=document.createElement("iframe");
        f.allow="camera";f.src="https://verify.test/verify";
        f.onload=()=>resolve(true);
        document.body.append(f);
      })`),
    );
    await app.evaluate(async ({ webContents }) => {
      const wc = webContents
        .getAllWebContents()
        .find((w) => w.getURL() === "https://example.com/");
      const frame = wc.mainFrame.framesInSubtree.find(
        (f) => f.origin === "https://verify.test",
      );
      await frame.executeJavaScript(
        "navigator.permissions.query({name:'camera'}).then(p=>p.state)",
      );
    });
    await click("site");
    await click("site:frameCamera:https%3A%2F%2Fverify.test:on");
    await page.waitForSelector('[data-a$="verify.test:off"]');
    await page.click("webview");
    assert.deepEqual(await frameVideo("https://verify.test"), [
      "granted",
      "ok",
    ]);
    await page.evaluate(() => current.view.reload());
    await page.waitForFunction(
      () =>
        !current.loading && current.view.getURL() === "https://example.com/",
    );
    await page.click("webview");
    await app.evaluate(({ dialog }) => {
      dialog.answer = 0;
    });
    assert.equal((await frameVideo("https://id.test"))[1], "NotAllowedError");
    await click("site");
    await click("site:set:video:block");
    await page.waitForSelector('[data-a="site:set:video:allow"]');
    assert.equal(await video(), "NotAllowedError");
    assert.equal((await frameVideo("https://id.test"))[1], "NotAllowedError");
    assert.equal(
      await page.evaluate(() =>
        desktop.site({
          id: current.view.getWebContentsId(),
          origin: "https://other.test",
          action: "set",
          device: "audio",
          value: "allow",
        }),
      ),
      null,
    );
    await open("https://other.test/");
    assert.equal(
      await page
        .locator("aside.site-panel [role=switch][aria-checked=true]")
        .count(),
      0,
    );
    await click("site:device:audio");
    await click("site:set:audio:block");
    await page.waitForSelector(".reset");
    assert.equal(rules()["https://other.test"].audio, "block");
    await open("https://example.com/");
    await click("site:reset");
    await page.waitForSelector('[data-a="site:set:video:allow"]');
    assert.deepEqual(rules(), { "https://other.test": { audio: "block" } });
    await click("site:cookies");
    await click("site:clear");
    await page.waitForSelector("aside", { state: "hidden" });
    const cookies = await app.evaluate(async ({ session }) =>
      (
        await session
          .fromPartition("persist:sites")
          .cookies.get({ name: "site" })
      ).map((c) => c.domain),
    );
    assert.deepEqual(cookies, ["other.test"]);
    await open("http://example.com/");
    assert.equal(
      await page.locator("aside.site-panel [role=switch]").count(),
      0,
    );
    await click("site:connection");
    await page.waitForSelector("aside h3");
    assert.match(await page.innerText("aside p"), /^http:/);
    console.log(
      "Site permissions, origin isolation, reset, cookie clearing and HTTP passed",
    );
  } finally {
    await app?.close();
    fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
  }
})();
