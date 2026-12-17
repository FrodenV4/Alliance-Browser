const { _electron } = require("playwright-core");
const fs = require("node:fs"),
  path = require("node:path"),
  http = require("node:http"),
  assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const profile = fs.mkdtempSync(
  path.join(require("node:os").tmpdir(), "Alliance-mouse-"),
);
const server = http.createServer((req, res) => {
  res.setHeader("Content-Type", "text/html");
  res.end('<title>Mouse test</title><a href="/next">Next</a>');
});
server.listen(0, "127.0.0.1", async () => {
  let app;
  try {
    app = await _electron.launch({
      executablePath: path.resolve("dist/Alliance/Alliance.exe"),
      env: { ...process.env, ALLIANCE_TEST_PROFILE: profile },
    });
    const page = await app.firstWindow();
    page.setDefaultTimeout(4000);
    await page.waitForSelector(".tab");
    const handle = await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].getNativeWindowHandle().readUInt32LE(),
    );

    const root = "http://127.0.0.1:" + server.address().port;
    const visit = async (suffix) => {
      await page.fill("#url", root + suffix);
      await page.press("#url", "Enter");
      await page.waitForFunction(
        (url) => current.url === url && current.ready && !current.loading,
        root + suffix,
      );
    };
    async function side(button, suffix, y = 200) {
      // Deliver button messages only to the test window, without moving the user's mouse.
      let ps = `Add-Type -Name MouseTest -Namespace Alliance -MemberDefinition '[System.Runtime.InteropServices.DllImport("user32.dll")] public static extern System.IntPtr SendMessage(System.IntPtr window, uint msg, System.IntPtr wParam, System.IntPtr lParam);'
 [Alliance.MouseTest]::SendMessage([IntPtr]${handle},0x20B,[IntPtr]${button * 65536 + button * 32},[IntPtr]${y * 65536 + 300})
 [Alliance.MouseTest]::SendMessage([IntPtr]${handle},0x20C,[IntPtr]${button * 65536},[IntPtr]${y * 65536 + 300})`;
      if (y === 70)
        ps +=
          "\n[Alliance.MouseTest]::SendMessage([IntPtr]" +
          handle +
          ",0x319,[IntPtr]" +
          handle +
          ",[IntPtr]" +
          button * 65536 +
          ")";
      execFileSync(
        "powershell.exe",
        ["-NoProfile", "-NonInteractive", "-Command", ps],
        { windowsHide: true },
      );
      await page.waitForTimeout(380);
      const actual = await page.evaluate(() => current.url);
      console.log("Mouse " + (button + 3), actual);
      assert.equal(actual, suffix ? root + suffix : "");
    }
    await visit("/one");
    await visit("/two");
    await visit("/three");
    await side(1, "/two");
    await side(1, "/one", 70);
    await side(2, "/two");
    await side(2, "/three", 70);
    await side(2, "/three");
    await page.click('[data-a="home"]');
    await side(1, "");
    await side(2, "/three");
    console.log("Windows mouse navigation OK");
  } catch (e) {
    console.error(e);
    process.exitCode = 1;
  } finally {
    await app?.close();
    server.close();
    fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
  }
});
