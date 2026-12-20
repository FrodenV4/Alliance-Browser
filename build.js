const fs = require("node:fs"),
  path = require("node:path");
async function build() {
  await require("./assets");
  const dir = process.env.ALLIANCE_OUT || "dist/Alliance",
    dest = dir + "/resources/app";
  fs.mkdirSync(dest, { recursive: true });
  fs.cpSync(path.dirname(require("electron")), dir, { recursive: true });
  fs.rmSync(dir + "/resources/default_app.asar", { force: true });
  for (const file of [
    "package.json",
    ...require("./bundle.json"),
    "bootstrap.js",
    "publisher.pem",
    "bundle.json",

    "app.ico",
    "NOTICE.txt",
    "README.md",
    "PERFORMANCE.md",
  ])
    fs.copyFileSync(file, dest + "/" + file);
  const exe = dir + "/Alliance.exe";
  fs.copyFileSync(dir + "/electron.exe", exe);
  fs.unlinkSync(dir + "/electron.exe");
  await require("rcedit").rcedit(exe, {
    icon: "app.ico",
    "version-string": {
      ProductName: "Alliance",
      FileDescription: "Alliance",
      OriginalFilename: "Alliance.exe",
    },
  });
}
build();
