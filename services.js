const { app, dialog, ipcMain, safeStorage, webContents } = require("electron");
const fs = require("node:fs"),
  path = require("node:path"),
  crypto = require("node:crypto");
const sync = require("./sync");
module.exports = async function (win, sites, send, tor) {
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
        popup: !!(
          ext.manifest.action?.default_popup ||
          ext.manifest.browser_action?.default_popup ||
          ext.manifest.options_ui?.page ||
          ext.manifest.options_page
        ),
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
  // GitHub handles sign-in in the normal site session. Only github.com gets
  // session cookies. Signed asset redirects are downloaded anonymously.
  const repo = "https://github.com/FrodenV4/Alliance-Browser";
  const release = global.allianceRelease;
  let source =
    prefs.updateSource ||
    (prefs.updates === null
      ? "off"
      : prefs.updates && prefs.updates !== localFeed
        ? "folder"
        : "github");
  let status = "",
    phase = "idle",
    available = "",
    checkedAt = 0,
    job = null;
  const info = () => ({
    ...prefs,
    source,
    status,
    phase,
    available,
    checkedAt,
    version: release.version,
  });
  function changed() {
    send("update-info", info());
  }
  function get(url, mode) {
    const store = mode === "store" || mode === "storeCDN";
    return new Promise((resolve, reject) => {
      const request = require("electron").net.request({
        session: store ? iconSession : sites,
        url,
        credentials: store || mode === "cdn" ? "omit" : "include",
        redirect: "manual",
        headers: { "Cache-Control": "no-cache" },
      });
      let ended = false;
      const timer = setTimeout(
        () => finish(null, "timeout"),
        store ? 60000 : 20000,
      );
      function finish(value, error) {
        if (ended) return;
        ended = true;
        clearTimeout(timer);
        if (error) reject(new Error(error));
        else resolve(value);
        request.abort();
      }
      request.on("error", () => finish(null, "network"));
      request.on("redirect", (_, method, location) => {
        let target;
        try {
          target = new URL(location, url);
        } catch {
          return finish(null, "redirect");
        }
        if (
          target.protocol !== "https:" ||
          target.username ||
          target.password ||
          target.port
        )
          return finish(null, "redirect");
        if (
          mode === "store" &&
          [
            "clients2.googleusercontent.com",
            "clients2.google.com",
            "dl.google.com",
          ].includes(target.hostname)
        )
          return finish(get(target.href, "storeCDN"));
        if (
          target.hostname === "github.com" &&
          /^\/(login|sessions|orgs\/)/.test(target.pathname)
        )
          return finish(null, "auth");
        if (mode === "latest" && target.origin === "https://github.com") {
          const match =
            /^\/FrodenV4\/Alliance-Browser\/releases\/tag\/v(\d{1,8}\.\d{1,8}\.\d{1,8})\/?$/i.exec(
              target.pathname,
            );
          return match ? finish(match[1]) : finish(null, "tag");
        }
        if (
          mode === "asset" &&
          [
            "release-assets.githubusercontent.com",
            "objects.githubusercontent.com",
            "github-releases.githubusercontent.com",
          ].includes(target.hostname)
        )
          return finish(get(target.href, "cdn"));
        finish(null, "redirect");
      });
      request.on("response", (res) => {
        const code = res.statusCode;
        if (code === 401 || code === 403 || code === 404)
          return finish(null, mode === "latest" ? "auth" : "missing");
        if (code !== 200 || mode === "latest") return finish(null, "network");
        let size = 0;
        const chunks = [];
        res.on("data", (chunk) => {
          size += chunk.length;
          if (size > (store ? 32 * 1024 * 1024 : 8000000))
            return finish(null, "size");
          chunks.push(chunk);
        });
        res.on("error", () => finish(null, "network"));
        res.on("end", () =>
          finish(
            store
              ? Buffer.concat(chunks)
              : Buffer.concat(chunks).toString("utf8"),
          ),
        );
      });
      request.end();
    });
  }
  const newer = (a, b) => a.localeCompare(b, "en", { numeric: true }) > 0;
  function task(mode, work) {
    if (job) return job;
    phase = mode;
    status =
      mode === "installing"
        ? "Скачиваем и проверяем подпись…"
        : "Проверяем обновления…";
    changed();
    job = Promise.resolve()
      .then(work)
      .catch((error) => {
        phase = error.message === "auth" ? "auth" : "error";
        status =
          {
            auth: "Войдите в GitHub с доступом к приватному репозиторию FrodenV4/Alliance-Browser.",
            missing:
              "Файл alliance.json недоступен. Проверьте доступ к выпуску или повторите позже.",
            invalid: "Подпись или версия пакета неверна. Обновление отклонено.",
            tag: "Некорректный номер выпуска GitHub.",
            size: "Пакет превышает допустимый размер.",
            redirect: "Неожиданное перенаправление GitHub. Загрузка отменена.",
            timeout: "GitHub не ответил вовремя. Повторите проверку позже.",
          }[error.message] ||
          "Не удалось проверить обновления. Проверьте подключение и повторите попытку.";
      })
      .finally(() => {
        job = null;
        changed();
      });
    return job;
  }
  async function check() {
    if (source === "off" || phase === "ready") return;
    return task("checking", async () => {
      if (source === "folder") {
        try {
          status = await release.check(prefs.updates);
        } catch {
          phase = "error";
          status = "Файл выпуска недоступен или подпись неверна";
          return;
        }
        phase = status.includes("готова") ? "ready" : "current";
      } else {
        const latest = await get(repo + "/releases/latest", "latest");
        available = newer(latest, release.version) ? latest : "";
        phase = available ? "available" : "current";
        status = available
          ? "Доступна версия " + available
          : "Установлена последняя версия";
      }
      checkedAt = Date.now();
    });
  }
  async function install() {
    if (job || source !== "github" || !available || phase === "ready") return;
    const version = available;
    return task("installing", async () => {
      const raw = await get(
        repo + "/releases/download/v" + version + "/alliance.json",
        "asset",
      );
      // Check the requested version before passing the original, still signed
      // document to the same verifier used at every application launch.
      try {
        if (JSON.parse(JSON.parse(raw).payload).version !== version)
          throw Error();
      } catch {
        throw Error("invalid");
      }
      const dir = await fs.promises.mkdtemp(path.join(root, "download-"));
      const file = path.join(dir, "alliance.json");
      try {
        await fs.promises.writeFile(file, raw, { flag: "wx" });
        try {
          status = await release.check(dir);
        } catch {
          throw Error("invalid");
        }
        phase = status.includes("готова") ? "ready" : "current";
      } finally {
        await fs.promises.unlink(file).catch(() => {});
        await fs.promises.rmdir(dir).catch(() => {});
      }
    });
  }
  function changeSource(next) {
    if (job || phase === "ready")
      throw Error("Сначала завершите текущее обновление");
    source = prefs.updateSource = next;
    available = "";
    checkedAt = 0;
    phase = "idle";
    status = "";
    save();
  }
  const periodic = () => {
    if (source === "github" && tor.blocked()) {
      tor.whenConnected(periodic);
      return;
    }
    if (source !== "off" && !job && phase !== "ready") check();
  };
  if (source === "folder") periodic();
  else if (app.isPackaged && !process.env.ALLIANCE_TEST_PROFILE)
    win.webContents.once("did-finish-load", () =>
      setTimeout(periodic, 1200).unref(),
    );
  setInterval(periodic, 3600000).unref();
  win.webContents.on("did-attach-webview", (_, wc) => {
    wc.on("did-finish-load", () => {
      if (
        source === "github" &&
        phase === "auth" &&
        wc.getURL().startsWith(repo)
      )
        check();
    });
  });
  // Anonymous icon and store downloads use the same proxy as sites without their cookies.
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
  const managed = path.join(root, "StoreExtensions");
  const installing = new Set();
  async function installStore(id) {
    if (typeof id !== "string" || !/^[a-p]{32}$/.test(id))
      throw Error("Откройте страницу расширения в магазине");
    if (prefs.extensions.some((x) => x.id === id))
      throw Error("Расширение уже установлено");
    if (installing.has(id)) throw Error("Установка уже выполняется");
    installing.add(id);
    let dir,
      keep = false;
    try {
      const params = new URLSearchParams({
        response: "redirect",
        prodversion: process.versions.chrome,
        prod: "chromecrx",
        os: "win",
        arch: "x64",
        acceptformat: "crx3",
        x: "id=" + id + "&installsource=ondemand&uc",
      });
      const bytes = await get(
        "https://clients2.google.com/service/update2/crx?" + params,
        "store",
      ).catch((e) => {
        throw Error(
          e.message === "size"
            ? "Пакет больше 32 МБ"
            : "Магазин не предоставил совместимый пакет",
        );
      });
      const { author, zip } = verifyStorePackage(bytes, id);
      await fs.promises.mkdir(managed, { recursive: true });
      dir = await fs.promises.mkdtemp(path.join(managed, id + "-"));
      await unpackStorePackage(dir, zip);
      const file = path.join(dir, "manifest.json");
      const m = JSON.parse(await fs.promises.readFile(file, "utf8"));
      if (
        ![2, 3].includes(m.manifest_version) ||
        m.theme ||
        m.app ||
        typeof m.name !== "string"
      )
        throw Error("Этот тип расширения не поддерживается");
      m.key = author;
      let name = m.name;
      if (/^__MSG_.+__$/.test(name) && /^[a-zA-Z_-]+$/.test(m.default_locale)) {
        try {
          const dict = JSON.parse(
            await fs.promises.readFile(
              path.join(dir, "_locales", m.default_locale, "messages.json"),
              "utf8",
            ),
          );
          const key = Object.keys(dict).find(
            (k) => k.toLowerCase() === name.slice(6, -2).toLowerCase(),
          );
          if (key) name = dict[key].message;
        } catch {}
      }
      const permissions = [
        ...new Set([
          ...(m.permissions || []),
          ...(m.host_permissions || []),
          ...(m.content_scripts || []).flatMap((x) => x.matches || []),
        ]),
      ];
      const clean = (s) =>
        String(s).replace(/[\x00-\x1f\u202a-\u202e\u2066-\u2069]/g, " ");
      if (
        !(await confirm(
          "Установить «" + clean(name).slice(0, 90) + "»?",
          "Расширения могут читать и менять страницы. Устанавливайте только те, которым доверяете. Совместимость с Chrome частичная.\n\nChrome Web Store · " +
            id +
            "\nВерсия " +
            clean(m.version).slice(0, 30) +
            "\nЗапрошенные разрешения и сайты:\n" +
            (clean(permissions.join(", ")).slice(0, 950) || "Не указаны"),
        ))
      )
        return info();
      await fs.promises.writeFile(file, JSON.stringify(m));
      const rec = { name, path: dir, enabled: true, store: true };
      await load(rec);
      if (rec.error || rec.id !== id) {
        if (!rec.error) exts.removeExtension(rec.id);
        throw Error("Не удалось загрузить расширение в Alliance");
      }
      prefs.extensions.push(rec);
      keep = true;
      save();
      return info();
    } finally {
      installing.delete(id);
      if (dir && !keep)
        await fs.promises
          .rm(dir, { recursive: true, force: true })
          .catch(() => {});
    }
  }
  const nightKeys = new WeakMap();
  async function night(wc) {
    if (wc.isDestroyed() || wc.session !== sites) return;
    const prior = nightKeys.get(wc);
    const url = wc.getURL();
    const enabled =
      /^https?:\/\//.test(url) &&
      prefs.darkSites?.includes(new URL(url).origin);
    if (!enabled && !prior) return;
    const job = (async () => {
      const key = await prior;
      if (key && !wc.isDestroyed())
        await wc.removeInsertedCSS(key).catch(() => {});
      if (enabled && !wc.isDestroyed() && wc.getURL() === url)
        return wc
          .insertCSS(
            "html{background:white!important;filter:invert(.9) hue-rotate(180deg)!important;color-scheme:light!important}img,video,canvas,iframe,svg image,[style*='background-image']{filter:invert(1) hue-rotate(180deg)!important}",
            { cssOrigin: "user" },
          )
          .catch(() => {});
    })();
    nightKeys.set(wc, job);
    await job;
  }
  win.webContents.on("did-attach-webview", (_, wc) => {
    wc.on("did-navigate", () => nightKeys.delete(wc));
    wc.on("dom-ready", () => night(wc));
  });
  async function handle(a, p) {
    switch (a) {
      case "favicon":
        return fetchIcon(p).catch(() => "");
      case "info":
        return info();
      case "darkSite": {
        if (!/^https?:\/\//.test(p) || new URL(p).origin !== p)
          throw Error("Откройте сайт");
        const list = new Set(prefs.darkSites || []);
        if (list.has(p)) list.delete(p);
        else list.add(p);
        prefs.darkSites = [...list];
        await Promise.all(
          webContents
            .getAllWebContents()
            .filter(
              (w) =>
                w.hostWebContents === win.webContents &&
                w.getURL().startsWith(p + "/"),
            )
            .map(night),
        );
        break;
      }
      case "installStore":
        return installStore(p);
      case "popupExt": {
        const rec = prefs.extensions[p];
        const m = rec.enabled && exts.getExtension(rec.id)?.manifest;
        if (!m) throw Error("Включите расширение");
        const page =
          m.action?.default_popup ||
          m.browser_action?.default_popup ||
          m.options_ui?.page ||
          m.options_page;
        const base = "chrome-extension://" + rec.id + "/";
        const url = new URL(page, base);
        if (!page || !url.href.startsWith(base))
          throw Error("Нет панели расширения");
        const popup = new (require("electron").BrowserWindow)({
          parent: win,
          width: 460,
          height: 640,
          autoHideMenuBar: true,
          title: rec.name,
          webPreferences: {
            session: sites,
            sandbox: true,
            contextIsolation: true,
            nodeIntegration: false,
          },
        });
        popup.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
        popup.webContents.on("will-navigate", (e, u) => {
          if (!u.startsWith(base)) e.preventDefault();
        });
        await popup.loadURL(url.href).catch(() => {
          popup.close();
          throw Error("Панель расширения недоступна");
        });
        return info();
      }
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
        if (a === "removeExt") {
          prefs.extensions.splice(p, 1);
          if (
            rec.store &&
            path.dirname(rec.path) === managed &&
            path.basename(rec.path).startsWith(rec.id + "-")
          )
            await fs.promises
              .rm(rec.path, { recursive: true, force: true })
              .catch(() => {});
        } else {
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
          if (a === "updates") {
            if (job || phase === "ready")
              throw Error("Сначала завершите текущее обновление");
            prefs.updates = dir;
            changeSource("folder");
            await check();
          } else {
            prefs.folder = dir;
            prefs.first = true;
          }
        }
        break;
      }
      case "stopSync":
        delete prefs.folder;
        break;
      case "stopUpdates":
        changeSource("off");
        break;
      case "githubUpdates":
        changeSource("github");
        await check();
        return info();
      case "installUpdate":
        await install();
        return info();
      case "restartUpdate":
        if (phase !== "ready" || !app.isPackaged)
          throw Error("Нет готового обновления");
        setTimeout(() => {
          app.relaunch();
          app.quit();
        }, 200);
        return true;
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

// Chrome Web Store CRX3. Both the publisher and extension must sign the same archive.
function verifyStorePackage(bytes, id) {
  const fail = () => {
    throw Error("Не удалось проверить подпись расширения");
  };
  if (
    bytes.length < 12 ||
    bytes.toString("ascii", 0, 4) !== "Cr24" ||
    bytes.readUInt32LE(4) !== 3
  )
    fail();
  const end = 12 + bytes.readUInt32LE(8);
  if (end > 1024 * 1024 || end >= bytes.length) fail();
  function fields(buf) {
    const out = new Map();
    let i = 0;
    function read() {
      let n = 0;
      for (let shift = 0; shift <= 28 && i < buf.length; shift += 7) {
        const v = buf[i++];
        n += (v & 127) * 2 ** shift;
        if (v < 128) return n;
      }
      fail();
    }
    while (i < buf.length) {
      const tag = read();
      if (tag % 8 !== 2) fail();
      const key = tag >>> 3,
        len = read();
      if (i + len > buf.length) fail();
      if (!out.has(key)) out.set(key, []);
      out.get(key).push(buf.subarray(i, i + len));
      i += len;
    }
    return out;
  }
  const one = (map, k) => (map.get(k)?.length === 1 ? map.get(k)[0] : fail());
  const hdr = fields(bytes.subarray(12, end)),
    data = one(hdr, 10000);
  const declared = one(fields(data), 1);
  const hexId = Buffer.from(
    [...id].reduce((s, c) => s + (c.charCodeAt(0) - 97).toString(16), ""),
    "hex",
  );
  if (!declared.equals(hexId)) fail();
  const length = Buffer.alloc(4);
  length.writeUInt32LE(data.length);
  const zip = bytes.subarray(end);
  let store = false,
    author;
  const proofs = [...(hdr.get(2) || []), ...(hdr.get(3) || [])];
  if (proofs.length > 10) fail();
  for (const proof of proofs) {
    const pair = fields(proof),
      key = one(pair, 1);
    const digest = crypto.createHash("sha256").update(key).digest();
    // Chromium components/crx_file/crx_verifier.cc, kPublisherKeyHash
    const publisher =
      digest.toString("hex") ===
      "61f7f2a6bfcf74cd0bc1fe2497cc9b04254c658f79f2145392867ea8366367cf";
    const developer = digest.subarray(0, 16).equals(declared);
    if (!publisher && !developer) continue;
    const verifier = crypto.createVerify("SHA256");
    for (const part of [Buffer.from("CRX3 SignedData\0"), length, data, zip])
      verifier.update(part);
    if (!verifier.verify({ key, format: "der", type: "spki" }, one(pair, 2)))
      fail();
    if (publisher) store = true;
    if (developer) author = key.toString("base64");
  }
  if (!store || !author) fail();
  return { zip, author };
}
async function unpackStorePackage(folder, zip) {
  const file = folder + ".zip";
  const code = String.raw`
$ErrorActionPreference="Stop"
Add-Type -AssemblyName System.IO.Compression.FileSystem
$base=$env:ALLIANCE_PACKAGE
$z=[IO.Compression.ZipFile]::OpenRead($base+".zip")
try{
 if($z.Entries.Count -gt 8000){throw "count"}
 $size=0L
 foreach($item in $z.Entries){
   $name=$item.FullName
   if($name -match '[\\:*?"<>|\x00-\x1f]' -or $name -match '(^|/)(\.{1,2}|CON|AUX|PRN|NUL|COM\d|LPT\d)(\.|/|$)' -or $name -match '[. ](/|$)'){throw "path"}
   if($name.StartsWith("_metadata/") -or $name.EndsWith("/")){continue}
   $dest=[IO.Path]::GetFullPath([IO.Path]::Combine($base,$name))
   if(!$dest.StartsWith($base+"\",[StringComparison]::OrdinalIgnoreCase)){throw "root"}
   $size+=$item.Length
   if($size -gt 134217728){throw "size"}
   $null=[IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($dest))
   [IO.Compression.ZipFileExtensions]::ExtractToFile($item,$dest,$false)
 }
}finally{$z.Dispose()}
`;
  await fs.promises.writeFile(file, zip, { flag: "wx" });
  try {
    await require("node:util").promisify(
      require("node:child_process").execFile,
    )(
      path.join(
        process.env.SystemRoot,
        "System32",
        "WindowsPowerShell",
        "v1.0",
        "powershell.exe",
      ),
      [
        "-NoProfile",
        "-NonInteractive",
        "-EncodedCommand",
        Buffer.from(code, "utf16le").toString("base64"),
      ],
      {
        windowsHide: true,
        timeout: 60000,
        env: { ...process.env, ALLIANCE_PACKAGE: folder },
      },
    );
  } finally {
    await fs.promises.unlink(file);
  }
}
