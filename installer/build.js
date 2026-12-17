const fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os");
const { execFileSync } = require("node:child_process");
const { _electron } = require("playwright-core");
const version = require("../package.json").version;
async function wallpaper() {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "Alliance-design-"));
  let app;
  try {
    app = await _electron.launch({
      args: ["."],
      env: { ...process.env, ALLIANCE_TEST_PROFILE: profile },
    });
    const page = await app.firstWindow();
    await page.waitForSelector(".tab");
    const image = await page.evaluate(() => {
      const c = document.createElement("canvas");
      drawSky(0, c);
      const crop = document.createElement("canvas");
      crop.width = 750;
      crop.height = 1200;
      crop.getContext("2d").drawImage(c, -1100, 0);
      return crop.toDataURL().split(",")[1];
    });
    fs.writeFileSync("dist/setup/sky.png", Buffer.from(image, "base64"));
  } finally {
    await app?.close();
    fs.rmSync(profile, { recursive: true, force: true, maxRetries: 3 });
  }
}
async function build() {
  if (
    require("../dist/Alliance/resources/app/package.json").version !== version
  )
    throw Error("Build the current Alliance version first");
  fs.mkdirSync("dist/setup", { recursive: true });
  if (!process.argv.includes("--ui-only")) await wallpaper();
  const run = (exe, args) =>
    execFileSync(exe, args, { stdio: "inherit", windowsHide: true });
  if (!process.argv.includes("--ui-only"))
    run("node_modules/innosetup/bin/ISCC.exe", [
      "/Q",
      "/DVersion=" + version,
      "installer/Alliance.iss",
    ]);
  const runtime = path.join(
    process.env.windir,
    "Microsoft.NET",
    "Framework64",
    "v4.0.30319",
  );
  const refs = ["WindowsBase", "PresentationCore", "PresentationFramework"].map(
    (n) => "/reference:" + path.join(runtime, "WPF", n + ".dll"),
  );
  const bytes = fs
    .readdirSync("dist/Alliance", { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile())
    .reduce(
      (sum, e) => sum + fs.statSync(path.join(e.parentPath, e.name)).size,
      0,
    );
  fs.writeFileSync(
    "dist/setup/Version.cs",
    '[assembly:System.Reflection.AssemblyVersion("' +
      version +
      '.0")]\n[assembly:System.Reflection.AssemblyProduct("Alliance")]\n[assembly:System.Reflection.AssemblyTitle("Alliance Setup")]\ninternal static class BuildInfo{public const int Size=' +
      (Math.ceil(bytes / 1048576) + 10) +
      ";}",
  );
  run(path.join(runtime, "csc.exe"), [
    "/nologo",
    "/target:winexe",
    "/platform:x64",
    "/codepage:65001",
    "/optimize+",
    "/win32icon:app.ico",
    "/reference:System.Windows.Forms.dll",
    "/reference:System.Xaml.dll",
    "/reference:System.Drawing.dll",
    ...refs,
    "/resource:installer\\Window.xaml,Layout",
    "/resource:dist\\setup\\sky.png,Sky",
    "/resource:dist\\setup\\Engine.exe,Engine",
    "/out:dist\\Alliance-Setup-" + version + "-x64.exe",
    path.resolve("dist/setup/Version.cs"),
    path.resolve("installer/Setup.cs"),
  ]);
}
build();
