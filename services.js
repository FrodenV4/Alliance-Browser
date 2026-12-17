const { app, dialog, ipcMain, safeStorage, webContents } = require("electron");
const fs = require("node:fs"),
  path = require("node:path"),
  crypto = require("node:crypto");
const sync = require("./sync");
module.exports = async function (win, sites, send) {
  const root = app.getPath("userData"),
    config = path.join(root, "features.json"),
    vault = path.join(root, "vault.bin");
  const prefs = fs.existsSync(config)
    ? JSON.parse(fs.readFileSync(config, "utf8"))
    : { id: crypto.randomUUID(), extensions: [] };
  const localFeed = path.resolve(
    path.dirname(process.execPath),
    "..",
    "updates",
  );
  if (
    app.isPackaged &&
    !process.env.ALLIANCE_TEST_PROFILE &&
    !Object.hasOwn(prefs, "updates") &&
    fs.existsSync(path.join(localFeed, "alliance.json"))
  )
    prefs.updates = localFeed;
  function write(file, content) {
    fs.writeFileSync(file + ".tmp", content);
    fs.renameSync(file + ".tmp", file);
  }
  const save = () => write(config, JSON.stringify(prefs));
  const choose = async (title) =>
    (await dialog.showOpenDialog(win, { title, properties: ["openDirectory"] }))
      .filePaths[0];
  const confirm = async (message, detail) =>
    (
      await dialog.showMessageBox(win, {
        message,
        detail,
        buttons: ["Отмена", "Продолжить"],
        defaultId: 0,
        cancelId: 0,
      })
    ).response === 1;
  const exts = sites.extensions;
  async function load(rec) {
    try {
      const ext = await exts.loadExtension(rec.path);
      Object.assign(rec, {
        name: ext.name,
        id: ext.id,
        version: ext.version,
        error: false,
      });
    } catch {
      rec.error = true;
    }
  }
  for (const rec of prefs.extensions) if (rec.enabled) await load(rec);
  function readVault() {
    if (!safeStorage.isEncryptionAvailable())
      throw Error("Хранилище Windows недоступно");
    return fs.existsSync(vault)
      ? JSON.parse(safeStorage.decryptString(fs.readFileSync(vault)))
      : [];
  }
  function store(list) {
    write(vault, safeStorage.encryptString(JSON.stringify(list)));
  }
  const pending = new Map();
  function discard(id) {
    const draft = pending.get(id);
    if (!draft) return;
    clearTimeout(draft.timer);
    draft.secret.fill(0);
    pending.delete(id);
    send("vault-dismiss", draft.token);
  }
  win.webContents.on("did-attach-webview", (_, wc) => {
    const id = wc.id;
    wc.on("dom-ready", () =>
      wc.send("vault-enabled", prefs.offerPasswords !== false),
    );
    wc.on("did-navigate", (_, url) => {
      const draft = pending.get(id);
      if (draft && !url.startsWith(draft.origin + "/")) discard(id);
    });
    wc.once("destroyed", () => discard(id));
  });
  ipcMain.on("vault-submit", (e, p) => {
    const w = e.sender;
    if (
      prefs.offerPasswords === false ||
      w.hostWebContents !== win.webContents ||
      w.session !== sites ||
      e.senderFrame !== w.mainFrame ||
      !w.isFocused() ||
      !w.getURL().startsWith("https://") ||
      new URL(w.getURL()).origin !== p.origin ||
      !p.pass
    )
      return;
    try {
      discard(w.id);
      const local = readVault().filter((x) => x.origin === p.origin);
      const user =
        p.user || (p.change && local.length === 1 ? local[0].user : "");
      if (!user) return;
      const prior = local.find((x) => x.user === user);
      if (prior?.pass === p.pass) return;
      const token = crypto.randomUUID(),
        id = w.id;
      pending.set(id, {
        user,
        origin: p.origin,
        token,
        prior: prior?.id,
        secret: safeStorage.encryptString(p.pass),
        timer: setTimeout(() => discard(id), 90000),
      });
      send("vault-offer", {
        tab: id,
        origin: p.origin,
        user,
        token,
        update: !!prior,
      });
    } catch {
      send("notice", "Хранилище паролей недоступно");
    }
  });
  const contactFile = path.join(root, "contact.bin");
  function readContact() {
    if (!fs.existsSync(contactFile)) return {};
    return JSON.parse(safeStorage.decryptString(fs.readFileSync(contactFile)));
  }
  function target(p) {
    const w = webContents.fromId(p.tab);
    if (
      !w ||
      w.hostWebContents !== win.webContents ||
      w.session !== sites ||
      !w.getURL().startsWith("https://") ||
      new URL(w.getURL()).origin !== p.origin
    )
      throw Error("Откройте нужный HTTPS-сайт");
    return w;
  }
  let status = "",
    checking = false;
  const release = global.allianceRelease;
  async function check() {
    if (checking) return;
    checking = true;
    try {
      status = await release.check(prefs.updates);
      if (status.includes("готова")) send("notice", status);
    } catch {
      status = "Файл выпуска недоступен или подпись неверна";
    } finally {
      checking = false;
    }
  }
  if (prefs.updates) check();
  setInterval(() => {
    if (prefs.updates) check();
  }, 3600000).unref();
  const info = () => ({ ...prefs, status, version: release.version });
  // Anonymous requests keep icon downloads separate from page sessions.
  const iconSession =
    require("electron").session.fromPartition("alliance-icons");
  async function fetchIcon(src) {
    const u = new URL(src);
    if (!["https:", "http:"].includes(u.protocol) || u.username || u.password)
      return "";
    const response = await iconSession.fetch(u.href, {
      credentials: "omit",
      referrerPolicy: "no-referrer",
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok || !response.body) return "";
    const type = response.headers
      .get("content-type")
      ?.split(";")[0]
      .trim()
      .toLowerCase();
    const chunks = [];
    let size = 0;
    for await (const part of response.body) {
      size += part.length;
      if (size > 512 * 1024) return "";
      chunks.push(part);
    }
    const bytes = Buffer.concat(chunks);
    let mime = type;
    if (bytes.subarray(0, 4).toString("hex") === "00000100")
      mime = "image/x-icon";
    if (
      !/^image\/(png|x-icon|vnd.microsoft.icon|jpeg|webp|gif|avif|svg\+xml)$/.test(
        mime,
      )
    )
      return "";
    return "data:" + mime + ";base64," + bytes.toString("base64");
  }
  async function handle(a, p) {
    switch (a) {
      case "favicon":
        return fetchIcon(p).catch(() => "");
      case "info":
        return info();
      case "extension": {
        const dir = await choose("Выберите папку с manifest.json");
        if (!dir || prefs.extensions.some((x) => x.path === dir)) return info();
        const manifest = JSON.parse(
          fs.readFileSync(path.join(dir, "manifest.json"), "utf8"),
        );
        if (
          !(await confirm(
            "Загрузить " + manifest.name + "?",
            "Расширение может читать и изменять страницы. Устанавливайте только проверенный код.\n" +
              dir,
          ))
        )
          return info();
        const rec = { path: dir, enabled: true, name: manifest.name };
        await load(rec);
        if (rec.error) throw Error("Расширение несовместимо");
        prefs.extensions.push(rec);
        break;
      }
      case "switchExt":
      case "removeExt": {
        const rec = prefs.extensions[p];
        if (rec.enabled && !rec.error) exts.removeExtension(rec.id);
        if (a === "removeExt") prefs.extensions.splice(p, 1);
        else {
          rec.enabled = !rec.enabled;
          if (rec.enabled) await load(rec);
        }
        break;
      }
      case "contact":
        return readContact();
      case "setContact": {
        if (!safeStorage.isEncryptionAvailable())
          throw Error("Хранилище Windows недоступно");
        const data = {};
        for (const key of [
          "given-name",
          "family-name",
          "email",
          "tel",
          "address-line1",
          "address-level2",
          "postal-code",
        ])
          if (typeof p[key] === "string" && p[key].trim())
            data[key] = p[key].trim().slice(0, 180);
        if (Object.keys(data).length)
          write(contactFile, safeStorage.encryptString(JSON.stringify(data)));
        else fs.rmSync(contactFile, { force: true });
        return true;
      }
      case "offerSetting": {
        prefs.offerPasswords = !!p;
        for (const wc of webContents.getAllWebContents())
          if (wc.hostWebContents === win.webContents && wc.session === sites)
            wc.send("vault-enabled", prefs.offerPasswords);
        if (!prefs.offerPasswords) for (const id of pending.keys()) discard(id);
        break;
      }
      case "acceptOffer":
      case "declineOffer": {
        const draft = pending.get(p.tab);
        if (!draft || p.token !== draft.token)
          throw Error("Предложение устарело");
        try {
          if (a === "declineOffer") return true;
          target({ tab: p.tab, origin: draft.origin });
          const list = readVault();
          const prior = list.find(
            (x) => x.origin === draft.origin && x.user === draft.user,
          );
          if (prior?.id !== draft.prior) throw Error("Запись уже изменена");
          const pass = safeStorage.decryptString(draft.secret);
          store([
            ...list.filter((x) => x !== prior),
            {
              id: crypto.randomUUID(),
              user: draft.user,
              origin: draft.origin,
              pass,
            },
          ]);
          return true;
        } finally {
          discard(p.tab);
        }
      }
      case "matches": {
        target(p);
        return p.kind === "login"
          ? readVault()
              .filter((x) => x.origin === p.origin)
              .map(({ id, user }) => ({ id, user }))
          : Object.keys(readContact()).length > 0;
      }
      case "fillContact": {
        const w = target(p);
        const script = function (origin, data) {
          const field = document.activeElement;
          if (
            location.origin !== origin ||
            !(field instanceof HTMLInputElement) ||
            field.form?.autocomplete === "off" ||
            field.form?.querySelector("input[type=password]")
          )
            return false;
          if (field.form && new URL(field.form.action).protocol !== "https:")
            return false;
          data.name = [data["given-name"], data["family-name"]]
            .filter(Boolean)
            .join(" ");
          data["street-address"] = data["address-line1"];
          let count = 0;
          for (const el of field.form
            ? [...field.form.querySelectorAll("input")]
            : [field]) {
            const key = el.autocomplete.split(" ").pop() || el.type;
            if (
              !["text", "tel", "email"].includes(el.type) ||
              !Object.hasOwn(data, key) ||
              !data[key] ||
              el.disabled ||
              el.readOnly ||
              el.value ||
              !el.checkVisibility({
                opacityProperty: true,
                visibilityProperty: true,
              }) ||
              !el.getBoundingClientRect().width
            )
              continue;
            Object.getOwnPropertyDescriptor(
              HTMLInputElement.prototype,
              "value",
            ).set.call(el, data[key]);
            el.dispatchEvent(new Event("input", { bubbles: true }));
            el.dispatchEvent(new Event("change", { bubbles: true }));
            count++;
          }
          return count > 0;
        };
        const ok = await w.executeJavaScriptInIsolatedWorld(1001, [
          {
            code:
              "(" +
              script.toString() +
              ")(..." +
              JSON.stringify([p.origin, readContact()]) +
              ")",
          },
        ]);
        if (!ok) throw Error("Нет подходящих пустых полей");
        return true;
      }
      case "list":
        return readVault().map(({ id, origin, user }) => ({
          id,
          origin,
          user,
        }));
      case "savePass": {
        target(p);
        if (!p.user || !p.pass) throw Error("Заполните оба поля");
        const list = readVault().filter(
          (x) => x.origin !== p.origin || x.user !== p.user,
        );
        list.push({
          id: crypto.randomUUID(),
          origin: p.origin,
          user: p.user,
          pass: p.pass,
        });
        store(list);
        return true;
      }
      case "deletePass":
      case "fillPass": {
        const list = readVault(),
          item = list.find((x) => x.id === p.id);
        if (!item) throw Error("Запись не найдена");
        if (a === "deletePass") {
          if (await confirm("Удалить пароль?", item.origin + " · " + item.user))
            store(list.filter((x) => x.id !== p.id));
          return true;
        }
        if (item.origin !== p.origin) throw Error("Адрес сайта не совпадает");
        const w = target(p);
        const script = function (origin, user, pass, focused) {
          if (location.origin !== origin) return false;
          const visible = (e) =>
            !e.disabled &&
            !e.readOnly &&
            e.checkVisibility({
              opacityProperty: true,
              visibilityProperty: true,
            }) &&
            e.getBoundingClientRect().width > 0;
          const active = document.activeElement;
          if (focused && !(active instanceof HTMLInputElement)) return false;
          const scope = focused ? active.form || document : document;
          const password = [
            ...scope.querySelectorAll(
              "input[type=password]:not([autocomplete=new-password])",
            ),
          ].find(visible);
          if (
            !password ||
            (password.form &&
              new URL(password.form.action).protocol !== "https:")
          )
            return false;
          if (
            focused &&
            (active.autocomplete === "off" ||
              active.autocomplete === "new-password" ||
              password.form !== active.form ||
              password.value ||
              password.autocomplete === "off" ||
              password.form?.autocomplete === "off")
          )
            return false;
          const login = [
            ...(password.form || document).querySelectorAll("input"),
          ].find(
            (e) => ["email", "text", "tel"].includes(e.type) && visible(e),
          );
          function put(el, v) {
            Object.getOwnPropertyDescriptor(
              HTMLInputElement.prototype,
              "value",
            ).set.call(el, v);
            el.dispatchEvent(new Event("input", { bubbles: true }));
            el.dispatchEvent(new Event("change", { bubbles: true }));
          }
          if (focused && active !== login && active !== password) return false;
          if (login) put(login, user);
          put(password, pass);
          return true;
        };
        const ok = await w.executeJavaScriptInIsolatedWorld(1001, [
          {
            code:
              "(" +
              script.toString() +
              ")(..." +
              JSON.stringify([item.origin, item.user, item.pass, !!p.focused]) +
              ")",
          },
        ]);
        if (!ok) throw Error("Откройте форму входа на сайте");
        return true;
      }
      case "folder":
      case "updates": {
        const dir = await choose(
          a === "folder"
            ? "Общая папка для синхронизации"
            : "Папка с подписанным alliance.json",
        );
        if (dir) {
          prefs[a] = dir;
          if (a === "updates") await check();
          else prefs.first = true;
        }
        break;
      }
      case "stopSync":
        delete prefs.folder;
        break;
      case "stopUpdates":
        prefs.updates = null;
        status = "";
        break;
      case "check":
        await check();
        return info();
      case "sync": {
        if (!prefs.folder) return null;
        const result = await sync(prefs.folder, prefs.id, p, prefs.first);
        if (prefs.first) {
          prefs.first = false;
          save();
        }
        return result;
      }
      default:
        throw Error("Неизвестная команда");
    }
    save();
    return info();
  }
  ipcMain.handle("feature", async (e, a, p) => {
    if (
      e.sender !== win.webContents ||
      e.senderFrame !== win.webContents.mainFrame
    )
      return;
    try {
      return { value: await handle(a, p) };
    } catch (err) {
      return {
        error: /^[А-ЯЁ]/.test(err.message)
          ? err.message
          : "Проверьте доступ и формат данных",
      };
    }
  });
};
