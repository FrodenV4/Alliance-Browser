const { app } = require("electron"),
  fs = require("node:fs"),
  path = require("node:path"),
  crypto = require("node:crypto");
if (process.env.ALLIANCE_TEST_PROFILE)
  app.setPath("userData", process.env.ALLIANCE_TEST_PROFILE);
const profile = app.getPath("userData"),
  cache = path.join(profile, "alliance-update.json");
const builtin = require("./package.json").version;
const allowed = require("./bundle.json");
const newer = (a, b) => a.localeCompare(b, "en", { numeric: true }) > 0;
function verify(raw) {
  const { payload, signature } = JSON.parse(raw);
  if (
    !crypto.verify(
      null,
      Buffer.from(payload),
      fs.readFileSync(path.join(__dirname, "publisher.pem")),
      Buffer.from(signature, "base64"),
    )
  )
    throw Error("Подпись не совпадает");
  const d = JSON.parse(payload);
  if (
    !/^\d+\.\d+\.\d+$/.test(d.version) ||
    d.format !== 1 ||
    !allowed.every((k) => typeof d.files[k] === "string")
  )
    throw Error("Неизвестный формат");
  return d;
}
let dir = __dirname,
  version = builtin;
if (app.isPackaged && fs.existsSync(cache)) {
  try {
    const d = verify(fs.readFileSync(cache, "utf8"));
    if (newer(d.version, builtin)) {
      const target = path.join(profile, "versions", d.version);
      fs.mkdirSync(target, { recursive: true });
      for (const name of allowed)
        fs.writeFileSync(path.join(target, name), d.files[name]);
      fs.copyFileSync(
        path.join(__dirname, "app.ico"),
        path.join(target, "app.ico"),
      );
      dir = target;
      version = d.version;
    }
  } catch (e) {
    console.warn("Обновление недоступно", e.message);
  }
}
let staged = version;
async function check(source) {
  if (!source) return "Выберите папку с выпусками";
  const file = path.join(source, "alliance.json");
  if ((await fs.promises.stat(file)).size > 8e6)
    throw Error("Слишком большой файл");
  const raw = await fs.promises.readFile(file, "utf8"),
    d = verify(raw);
  if (newer(d.version, staged)) {
    await fs.promises.writeFile(cache + ".tmp", raw);
    await fs.promises.rename(cache + ".tmp", cache);
    staged = d.version;
  }
  return staged !== version
    ? "Версия " + staged + " готова. Перезапустите Alliance"
    : "Установлена последняя версия";
}
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on("second-instance", () => {
    const w = require("electron").BrowserWindow.getAllWindows()[0];
    if (w) {
      w.restore();
      w.show();
      w.focus();
    }
  });
  global.allianceRelease = { version, check };
  require(path.join(dir, "main.js"));
}
