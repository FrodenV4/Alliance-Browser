const {
  app,
  BrowserWindow,
  ipcMain,
  session,
  Menu,
  shell,
  dialog,
} = require("electron");
const path = require("node:path");
if (process.env.ALLIANCE_TEST_PROFILE)
  app.setPath("userData", process.env.ALLIANCE_TEST_PROFILE);
// Process policy must be set before Chromium initializes. Never cap the
// renderer count or disable cross-site isolation to achieve consolidation.
const modes = ["standard", "balanced", "compact"];
const modeFile = path.join(app.getPath("userData"), "memory-mode.txt");
function readMode() {
  try {
    const mode = require("node:fs").readFileSync(modeFile, "utf8").trim();
    if (modes.includes(mode)) return mode;
  } catch {}
  return "balanced";
}
const runningMode = readMode();
let selectedMode = runningMode;
if (runningMode !== "standard")
  app.commandLine.appendSwitch("process-per-site");
if (runningMode === "compact")
  app.commandLine.appendSwitch("enable-low-end-device-mode");
const valid = (url) => /^https?:\/\//i.test(url);
const faceit = (url) => /^https:\/\/(?:www\.)?faceit\.com(?:\/|$)/i.test(url);

// Only accept a server address, never pass arbitrary launch options to Steam.
function csServer(raw) {
  if (typeof raw !== "string" || raw.length > 1024) return null;
  let link;
  try {
    link = decodeURIComponent(raw);
  } catch {
    return null;
  }
  const match =
    /^steam:\/\/(?:connect\/|(?:run|rungame|launch)\/730\/(?:\d+\/|\/)?\+?connect +)([a-z0-9.-]+):([0-9]{1,5})\/?$/i.exec(
      link,
    );
  if (!match || !Number(match[2]) || Number(match[2]) > 65535) return null;
  const host = match[1];
  if (
    require("node:net").isIP(host) !== 4 &&
    !(
      host.length <= 253 &&
      /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i.test(host)
    )
  )
    return null;
  return host + ":" + Number(match[2]);
}
// Rebuild allowed app links from validated fields. Never pass a page's raw URL to Windows.
function applicationLink(raw) {
  if (typeof raw !== "string" || raw.length > 2048) return;
  let u;
  try {
    u = new URL(raw);
  } catch {
    return;
  }
  if (u.password || u.username || u.port) return;
  const web =
    u.protocol === "https:" && ["t.me", "telegram.me"].includes(u.hostname);
  const tg = u.protocol === "tg:" && ["", "/"].includes(u.pathname);
  if (web || tg) {
    let invite, domain, post;
    const parts = u.pathname.replace(/\/$/, "").slice(1).split("/");
    if (web) {
      if (parts[0] === "joinchat" && parts.length === 2) invite = parts[1];
      else if (parts[0].startsWith("+") && parts.length === 1)
        invite = parts[0].slice(1);
      else if (parts.length <= 2) [domain, post] = parts;
    } else if (u.hostname === "join") invite = u.searchParams.get("invite");
    else if (u.hostname === "resolve") {
      domain = u.searchParams.get("domain");
      post = u.searchParams.get("post");
    }
    if (invite && /^[\w-]{6,128}$/.test(invite) && !/^\d+$/.test(invite))
      return ["Telegram", "tg://join?invite=" + invite];
    if (
      domain &&
      /^[a-z][\w]{2,31}$/i.test(domain) &&
      !/^(share|addstickers|joinchat|proxy|socks|login|confirmphone|invoice|settings|addemoji|boost|giftcode)$/i.test(
        domain,
      ) &&
      (!post || /^\d{1,14}$/.test(post))
    ) {
      const query = new URLSearchParams({ domain });
      if (post) query.set("post", post);
      for (const key of [
        "start",
        "startgroup",
        "startapp",
        "thread",
        "comment",
      ]) {
        const v = u.searchParams.get(key);
        if (v && /^[\w-]{1,128}$/.test(v)) query.set(key, v);
      }
      return ["Telegram", "tg://resolve?" + query];
    }
  }
  if (/^discord:\/\/(?:-\/)?invite\/[\w-]{2,64}$/i.test(raw))
    return ["Discord", "discord://-/invite/" + raw.split("/").pop()];
  if (
    /^spotify:(track|album|playlist|artist|episode|show):[a-zA-Z0-9]{22}$/.test(
      raw,
    )
  )
    return ["Spotify", raw];
}
const downloads = new Map();
app.setAppUserModelId("Alliance.Browser");
app.whenReady().then(async () => {
  const win = new BrowserWindow({
    width: 1400,
    height: 920,
    minWidth: 830,
    minHeight: 570,
    frame: false,
    show: false,
    backgroundColor: "#131320",
    icon: path.join(__dirname, "app.ico"),
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      webviewTag: true,
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });
  Menu.setApplicationMenu(null);
  const host = win.webContents;
  const send = (...args) => {
    if (!host.isDestroyed()) host.send("event", ...args);
  };
  host.on("will-navigate", (e) => e.preventDefault());
  host.setWindowOpenHandler(() => ({ action: "deny" }));
  host.on("will-attach-webview", (e, p, params) => {
    if (!valid(params.src) || params.partition !== "persist:sites")
      return e.preventDefault();
    p.preload = path.join(__dirname, "preload.js");
    p.additionalArguments = ["--alliance-guest"];
    Object.assign(p, {
      nodeIntegration: false,
      sandbox: true,
      contextIsolation: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      webviewTag: false,
    });
  });
  const sites = session.fromPartition("persist:sites");
  let activeId = 0;
  let gestures = new WeakMap();
  ipcMain.on("page-action", (e) => {
    const wc = e.sender;
    if (
      wc.hostWebContents === host &&
      wc.session === sites &&
      e.senderFrame === wc.mainFrame &&
      wc.getURL().startsWith("https://") &&
      wc.isFocused() &&
      activeId === wc.id
    )
      gestures.set(wc, performance.now());
  });
  function recentAction(wc) {
    return (
      !!wc &&
      !wc.isDestroyed() &&
      wc.isFocused() &&
      activeId === wc.id &&
      performance.now() - gestures.get(wc) < 5000
    );
  }
  function allowCopy(wc, permission, origin, details) {
    return (
      permission === "clipboard-sanitized-write" &&
      details.isMainFrame &&
      recentAction(wc) &&
      origin?.startsWith("https://") &&
      originOf(origin) === originOf(wc.getURL())
    );
  }
  const opening = new WeakSet();
  async function openApp(wc, appLink, webFallback = false) {
    if (!appLink || opening.has(wc)) return;
    opening.add(wc);
    gestures.delete(wc);
    const [name, target] = appLink;
    try {
      const source = new URL(wc.getURL()).hostname;
      const { response } = await dialog.showMessageBox(win, {
        title: "Alliance",
        message: "Открыть " + name + "?",
        detail:
          source +
          " предлагает перейти в приложение. Оно использует своё подключение к сети.",
        buttons: [
          "Открыть " + name,
          webFallback ? "Открыть в браузере" : "Отмена",
        ],
        cancelId: 1,
        defaultId: 1,
      });
      if (wc.isDestroyed() || wc.id !== activeId) return;
      if (response === 0) {
        try {
          await shell.openExternal(target);
          return;
        } catch {
          send(
            "notice",
            "Не удалось открыть " +
              name +
              ". Проверьте, установлено ли приложение.",
          );
        }
      }
      if (webFallback) send("open", webFallback, false);
    } finally {
      opening.delete(wc);
    }
  }
  async function connect(wc, link) {
    if (!recentAction(wc)) return;
    const appLink = applicationLink(link);
    if (appLink) return openApp(wc, appLink);
    if (!faceit(wc.getURL()) || !/^steam:/i.test(link)) return;
    const server = csServer(link);
    if (!server) {
      send(
        "notice",
        "Неизвестный формат ссылки Steam. Скопируйте адрес на FACEIT.",
      );
      return;
    }
    gestures.delete(wc);
    const origin = new URL(wc.getURL()).origin;
    const { response } = await dialog.showMessageBox(win, {
      type: "question",
      title: "Alliance · FACEIT",
      message: "Подключиться к серверу CS2?",
      detail: origin + "\n\nconnect " + server,
      buttons: ["Открыть Steam", "Скопировать команду", "Отмена"],
      defaultId: 0,
      cancelId: 2,
    });
    if (wc.isDestroyed() || !wc.getURL().startsWith(origin + "/")) return;
    if (response === 1) {
      const { clipboard } = require("electron");
      const text = "connect " + server;
      clipboard.writeText(text);
      if (clipboard.readText() !== text) {
        send(
          "notice",
          "Не удалось записать команду в буфер. Попробуйте ещё раз.",
        );
        return;
      }
      send("notice", "Команда скопирована. Вставьте её в консоль CS2.");
    } else if (response === 0) {
      try {
        await shell.openExternal("steam://connect/" + server);
      } catch {
        send(
          "notice",
          "Не удалось открыть Steam. Выберите «Скопировать команду».",
        );
      }
    }
  }
  const fs = require("node:fs");
  const permissionsFile = path.join(
    app.getPath("userData"),
    "site-permissions.json",
  );
  let rules = {};
  try {
    const saved = JSON.parse(fs.readFileSync(permissionsFile, "utf8"));
    if (saved && typeof saved === "object") rules = saved;
  } catch (error) {
    if (error.code !== "ENOENT")
      console.warn("Не удалось прочитать разрешения сайтов");
  }
  const devices = { video: "камеру", audio: "микрофон" };
  const originOf = (url) => {
    try {
      return valid(url) ? new URL(url).origin : "";
    } catch {
      return "";
    }
  };
  const mediaGrants = new WeakMap();
  const tor = setupTor({ host, sites, fs, send });
  const guard = setupGuard({
    tor,
    host,
    sites,
    fs,
    mediaGrants,
    isActive: (w) => activeId === w.id,
  });
  const cameraChecks = new WeakMap();
  function pageGrants(wc) {
    if (!mediaGrants.has(wc)) mediaGrants.set(wc, new Set());
    return mediaGrants.get(wc);
  }
  const mediaContext = (wc, origin, details) => {
    if (
      !wc ||
      wc.isDestroyed() ||
      wc.hostWebContents !== host ||
      !origin.startsWith("https://") ||
      (details.securityOrigin && originOf(details.securityOrigin) !== origin)
    )
      return null;
    const top = originOf(wc.getURL());
    if (
      !top.startsWith("https://") ||
      (details.isMainFrame && top !== origin) ||
      (details.embeddingOrigin && originOf(details.embeddingOrigin) !== top)
    )
      return null;
    return top;
  };
  const blocked = (top, origin, k) =>
    rules[top]?.[k] === "block" || rules[origin]?.[k] === "block";
  const granted = (wc, top, origin, k) =>
    !blocked(top, origin, k) &&
    ((top === origin && rules[top]?.[k] === "allow") ||
      mediaGrants.get(wc)?.has(origin + " " + k));
  sites.setPermissionCheckHandler((wc, type, url, details) => {
    if (type !== "media") return allowCopy(wc, type, url, details);
    const origin = originOf(url);
    const top = mediaContext(wc, origin, details);
    if (top && top !== origin && details.mediaType === "video") {
      if (!cameraChecks.has(wc)) cameraChecks.set(wc, new Set());
      const checks = cameraChecks.get(wc);
      if (checks.size < 32) checks.add(origin);
    }
    return (
      !!top &&
      Object.hasOwn(devices, details.mediaType) &&
      granted(wc, top, origin, details.mediaType)
    );
  });
  ipcMain.handle(
    "site-panel",
    async (e, { id, origin, action, device, value }) => {
      if (e.sender !== host || e.senderFrame !== host.mainFrame) return null;
      const wc = require("electron").webContents.fromId(id);
      const matches = () =>
        wc &&
        !wc.isDestroyed() &&
        wc.session === sites &&
        wc.hostWebContents === host &&
        !!origin &&
        originOf(wc.getURL()) === origin;
      if (!matches()) return null;
      const secure = origin.startsWith("https://");
      const embedded = () => {
        const checks = cameraChecks.get(wc);
        if (!checks || !secure) return [];
        const frames = wc.mainFrame.framesInSubtree;
        return [...checks]
          .filter(
            (site) =>
              site !== origin &&
              !blocked(origin, site, "video") &&
              frames.some((frame) => frame.origin === site),
          )
          .map((site) => ({
            site,
            allowed: granted(wc, origin, site, "video"),
          }));
      };
      if (action === "frameCamera") {
        const site = decodeURIComponent(device);
        const entry = embedded().find((row) => row.site === site);
        if (!entry) return null;
        const grants = pageGrants(wc);
        if (value === "off") grants.delete(site + " video");
        else if (value === "on" && !entry.allowed) {
          const { response } = await dialog.showMessageBox(win, {
            type: "question",
            title: "Alliance",
            message: "Разрешить доступ к камере?",
            detail:
              "Встроенный сервис " +
              site +
              " на сайте " +
              origin +
              " получит доступ до перезагрузки страницы.",
            buttons: ["Отмена", "Разрешить"],
            defaultId: 0,
            cancelId: 0,
          });
          if (!matches() || mediaGrants.get(wc) !== grants) return null;
          if (response === 1 && embedded().some((row) => row.site === site))
            grants.add(site + " video");
        }
      }
      if (action === "set" || action === "reset") {
        if (!secure) return null;
        const next = { ...rules };
        if (action === "reset") delete next[origin];
        else {
          if (
            !Object.hasOwn(devices, device) ||
            !["allow", "block", "ask"].includes(value)
          )
            return null;
          const row = { ...rules[origin] };
          if (value === "ask") delete row[device];
          else row[device] = value;
          if (Object.keys(row).length) next[origin] = row;
          else delete next[origin];
        }
        fs.writeFileSync(permissionsFile + ".tmp", JSON.stringify(next));
        fs.renameSync(permissionsFile + ".tmp", permissionsFile);
        rules = next;
        for (const tab of require("electron").webContents.getAllWebContents()) {
          if (mediaGrants.has(tab) && originOf(tab.getURL()) === origin)
            mediaGrants.delete(tab);
        }
      }
      if (action === "clear") {
        await sites.clearData({
          origins: [origin],
          originMatchingMode: "origin-in-all-contexts",
          dataTypes: [
            "cookies",
            "localStorage",
            "indexedDB",
            "serviceWorkers",
            "fileSystems",
            "cache",
            "webSQL",
            "backgroundFetch",
          ],
        });
        if (!matches()) return null;
      }
      const count =
        action === "cookies"
          ? (await sites.cookies.get({ url: wc.getURL() })).length
          : null;
      return matches()
        ? {
            secure,
            origin,
            permissions: rules[origin] || {},
            count,
            embedded: embedded(),
          }
        : null;
    },
  );
  sites.setPermissionRequestHandler(async (wc, type, cb, details) => {
    if (!wc || wc.isDestroyed() || !wc.isFocused() || activeId !== wc.id)
      return cb(false);
    if (type === "clipboard-sanitized-write")
      return cb(allowCopy(wc, type, details.requestingUrl, details));
    if (type === "openExternal") {
      cb(false);
      if (
        details.isMainFrame &&
        originOf(details.requestingUrl) === originOf(wc.getURL())
      )
        void connect(wc, details.externalURL);
      return;
    }
    if (type === "fullscreen") return cb(true);
    if (type !== "media") return cb(false);
    const origin = originOf(details.securityOrigin || details.requestingUrl);
    const top = mediaContext(wc, origin, details);
    if (!top) return cb(false);
    const types = details.mediaTypes || [];
    if (
      !types.length ||
      types.some((k) => !Object.hasOwn(devices, k) || blocked(top, origin, k))
    )
      return cb(false);
    const document = wc.mainFrame;
    const allowed = pageGrants(wc);
    const valid = () =>
      mediaContext(wc, origin, details) === top &&
      wc.mainFrame === document &&
      mediaGrants.get(wc) === allowed &&
      types.every((k) => !blocked(top, origin, k));
    if (!details.isMainFrame) {
      // Electron supplies an origin and URL, but no requesting frame ID.
      // Reject ambiguous requests if any matching frame lacks delegation.
      const frames = document.framesInSubtree.filter(
        (f) =>
          f !== document &&
          f.origin === origin &&
          f.url.split("#")[0] === details.requestingUrl.split("#")[0],
      );
      if (!frames.length) return cb(false);
      const features = types.map((k) =>
        k === "video" ? "camera" : "microphone",
      );
      const policy = await Promise.all(
        frames.map(async (f) => {
          try {
            return await f.executeJavaScript(
              JSON.stringify(features) +
                ".every(name=>document.featurePolicy.allowsFeature(name))",
            );
          } catch {
            return false;
          }
        }),
      );
      if (!policy.every((v) => v === true) || !valid()) return cb(false);
    }
    const pending = types.filter((k) => !granted(wc, top, origin, k));
    if (!pending.length) return cb(true);
    const { response } = await dialog.showMessageBox(win, {
      type: "question",
      title: "Alliance",
      message: "Разрешить доступ к устройствам?",
      detail:
        (top === origin
          ? "Сайт " + top
          : "Встроенный сервис " + origin + " на сайте " + top) +
        " запрашивает " +
        pending.map((k) => devices[k]).join(" и ") +
        ". Разрешение действует до перезагрузки страницы.",
      buttons: ["Запретить", "Разрешить на этой странице"],
      cancelId: 0,
      defaultId: 0,
    });
    if (response !== 1 || !valid()) return cb(false);
    for (const k of pending) allowed.add(origin + " " + k);
    cb(true);
  });
  sites.on("will-download", (event, item) => {
    const filename = item.getFilename();
    if (
      /[\u202a-\u202e\u2066-\u2069]|\.(?:exe|msi|msix|scr|com|bat|cmd|ps1|vbs|wsf|hta|reg|lnk|js|jse|jar|pif|cpl|url)[. ]*$/i.test(
        filename,
      )
    ) {
      const safeName = filename.replace(
        /[\u0000-\u001f\u202a-\u202e\u2066-\u2069]/g,
        "�",
      );
      const choice = dialog.showMessageBoxSync(win, {
        type: "warning",
        title: "Alliance · Защита",
        message: "Скачать потенциально опасный файл?",
        detail:
          safeName +
          "\n" +
          originOf(item.getURL()) +
          "\n\nЭтот файл может запускать команды или менять настройки компьютера. Продолжайте, только если доверяете источнику.",
        buttons: ["Отмена", "Скачать"],
        defaultId: 0,
        cancelId: 0,
      });
      if (choice !== 1) {
        event.preventDefault();
        return;
      }
    }
    const id = crypto.randomUUID();
    const report = (status) =>
      send("download", {
        id,
        status,
        name: item.getFilename(),
        received: item.getReceivedBytes(),
        total: item.getTotalBytes(),
      });
    downloads.set(id, item);
    report("progressing");
    let lastReport = 0;
    item.on("updated", (_, state) => {
      const time = performance.now();
      if (state !== "progressing" || time - lastReport >= 150) {
        lastReport = time;
        report(state);
      }
    });
    item.once("done", (_, state) => {
      downloads.set(id, item.getSavePath());
      report(state);
    });
  });
  // Chromium may consume WM_XBUTTONUP before Windows emits WM_APPCOMMAND.
  // Coalesce only duplicate signals from different paths, never two raw clicks.
  let lastSide;
  function side(button, source) {
    if (button !== 1 && button !== 2) return;
    const now = performance.now();
    if (
      lastSide?.button === button &&
      now - lastSide.time < 120 &&
      !lastSide.sources.has(source)
    ) {
      lastSide.sources.add(source);
      return;
    }
    lastSide = { button, time: now, sources: new Set([source]) };
    send("navigate-history", button === 1 ? "back" : "next");
  }
  if (process.platform === "win32")
    win.hookWindowMessage(0x020c, (w) => side(w.readUInt16LE(2), "windows"));
  win.on("app-command", (event, command) => {
    if (command !== "browser-backward" && command !== "browser-forward") return;
    event.preventDefault();
    side(command === "browser-backward" ? 1 : 2, "command");
  });
  ipcMain.on("side-button", (e, button) => {
    if (e.sender === host || e.sender.hostWebContents === host)
      side(button, "renderer");
  });
  function shortcuts(wc) {
    wc.on("before-input-event", (event, k) => {
      if (k.type !== "keyDown") return;
      const key =
        (k.control ? "Ctrl+" : "") +
        (k.shift ? "Shift+" : "") +
        (k.alt ? "Alt+" : "") +
        k.code.replace(/^Key|^Digit/, "");
      if (
        /^(Ctrl\+(Shift\+)?(T|Tab)|Ctrl\+([WLRDHJFK0-9]|Equal|Minus)|Alt\+(ArrowLeft|ArrowRight|Home)|F5|F11|Escape)$/.test(
          key,
        )
      ) {
        if (key !== "Escape") event.preventDefault();
        send("key", key);
      }
    });
  }
  shortcuts(host);
  host.on("did-attach-webview", (_, wc) => {
    shortcuts(wc);
    tor.applyRTC(wc);
    guard.attach(wc);
    wc.on("did-navigate", () => {
      if (recentAction(wc) && applicationLink(wc.getURL()))
        void openApp(wc, applicationLink(wc.getURL()));
      gestures.delete(wc);
      mediaGrants.delete(wc);
      cameraChecks.delete(wc);
    });
    wc.on("will-frame-navigate", (e) => {
      if (/^(steam|tg|spotify|discord):/i.test(e.url)) {
        e.preventDefault();
        if (
          e.isMainFrame ||
          (/^steam:/i.test(e.url) && faceit(e.initiator?.url))
        )
          void connect(wc, e.url);
      }
    });
    wc.setWindowOpenHandler(({ url, disposition }) => {
      if (valid(url) && guard.blockPopup(wc, url)) return { action: "deny" };
      if (
        valid(url) &&
        disposition !== "background-tab" &&
        recentAction(wc) &&
        applicationLink(url)
      )
        void openApp(wc, applicationLink(url), url);
      else if (valid(url)) send("open", url, disposition === "background-tab");
      else void connect(wc, url);
      return { action: "deny" };
    });
    for (const ev of ["will-navigate", "will-redirect"])
      wc.on(ev, (e, url) => {
        if (!valid(url)) {
          e.preventDefault();
          if (ev === "will-navigate" || e.isMainFrame) void connect(wc, url);
        }
      });
    wc.on("context-menu", (_, p) => {
      const options = [];
      if (valid(p.linkURL))
        options.push(
          {
            label: "Открыть в новой вкладке",
            click: () => send("open", p.linkURL),
          },
          {
            label: "Копировать ссылку",
            click: () => require("electron").clipboard.writeText(p.linkURL),
          },
        );
      if (p.hasImageContents)
        options.push({
          label: "Копировать изображение",
          click: () => wc.copyImageAt(p.x, p.y),
        });
      if (p.isEditable)
        options.push(
          { role: "cut", label: "Вырезать" },
          { role: "paste", label: "Вставить" },
        );
      if (p.selectionText)
        options.push(
          { role: "copy", label: "Копировать" },
          {
            label: "Искать выделенное",
            click: () => send("query", p.selectionText),
          },
        );
      options.push(
        { role: "selectAll", label: "Выделить всё" },
        { label: "Обновить", click: () => wc.reload() },
        { label: "Печать…", click: () => wc.print() },
      );
      Menu.buildFromTemplate(options).popup({ window: win });
    });
  });
  ipcMain.on("control", (e, action, id) => {
    if (e.sender !== host || e.senderFrame !== host.mainFrame) return;
    switch (action) {
      case "openTelegram": {
        const wc = require("electron").webContents.fromId(activeId);
        if (wc && wc.hostWebContents === host && wc.session === sites) {
          const link = applicationLink(wc.getURL());
          if (link) void openApp(wc, link);
          else send("notice", "Ссылка Telegram не поддерживается");
        }
        break;
      }
      case "active":
        if (id !== activeId) gestures = new WeakMap();
        activeId = id;
        break;
      case "close":
        win.close();
        break;
      case "min":
        win.minimize();
        break;
      case "max":
        win.isMaximized() ? win.unmaximize() : win.maximize();
        break;
      case "full":
        win.setFullScreen(!win.isFullScreen());
        break;
      case "escape":
        win.setFullScreen(false);
        break;
      case "reveal":
        if (typeof downloads.get(id) === "string" && downloads.get(id))
          shell.showItemInFolder(downloads.get(id));
        break;
      case "cancel":
        downloads.get(id)?.cancel?.();
        break;
      case "clear":
        Promise.all([sites.clearStorageData(), sites.clearCache()]).then(() =>
          send("cleared"),
        );
        break;
    }
  });
  for (const ev of ["maximize", "unmaximize"])
    win.on(ev, () => send("max", win.isMaximized()));
  win.on("ready-to-show", () => win.show());
  await require("./services")(win, sites, send, tor);
  win.loadFile(path.join(__dirname, "index.html"));
});
app.on("window-all-closed", () => app.quit());

// Open-addressed index into the original ASCII text. Confirm every hash hit
// against the full domain, keeping no separate JS string per rule.
function domainIndex(raw) {
  if (raw.length > 6000000 || !raw.startsWith("# Title: HaGeZi"))
    throw Error("format");
  let lines = 1;
  for (let i = raw.indexOf("\n"); i >= 0; i = raw.indexOf("\n", i + 1)) lines++;
  // At most 60% load even when list metadata is missing or inaccurate.
  const capacity = 2 ** Math.ceil(Math.log2(Math.min(lines, 300000) / 0.6));
  const offsets = new Uint32Array(capacity),
    mask = offsets.length - 1;
  const hash = (name) => {
    let h = 2166136261;
    for (let i = 0; i < name.length; i++)
      h = Math.imul(h ^ name.charCodeAt(i), 16777619);
    return h & mask;
  };
  let size = 0;
  for (let pos = 0; pos < raw.length;) {
    let end = raw.indexOf("\n", pos);
    if (end < 0) end = raw.length;
    if (raw[pos] !== "#" && end > pos) {
      const name = raw.slice(pos, end).trim();
      if (
        name.length <= 253 &&
        /^[a-z0-9_.-]+$/.test(name) &&
        name.includes(".")
      ) {
        if (++size > 300000) throw Error("limit");
        let i = hash(name);
        while (offsets[i]) i = (i + 1) & mask;
        offsets[i] = pos;
      }
    }
    pos = end + 1;
  }
  if (size < 10000) throw Error("truncated");
  return {
    size,
    has(name) {
      for (let i = hash(name); offsets[i]; i = (i + 1) & mask) {
        const p = offsets[i];
        if (
          raw.startsWith(name, p) &&
          (!raw[p + name.length] || "\r\n".includes(raw[p + name.length]))
        )
          return true;
      }
      return false;
    },
  };
}
function setupGuard({ host, sites, fs, mediaGrants, isActive, tor }) {
  const dir = path.join(app.getPath("userData"), "filters");
  fs.mkdirSync(dir, { recursive: true });
  const settings = path.join(dir, "exceptions.json");
  let exceptions = new Set();
  try {
    exceptions = new Set(JSON.parse(fs.readFileSync(settings, "utf8")));
  } catch {}
  const lists = {},
    cache = new Map(),
    counts = new WeakMap(),
    busy = new WeakMap(),
    edited = new WeakSet();
  const names = ["light", "tif.mini"];
  const file = (n) => path.join(dir, n + ".txt");
  for (const n of names) {
    try {
      if (fs.statSync(file(n)).size <= 6000000)
        lists[n] = domainIndex(fs.readFileSync(file(n), "utf8"));
    } catch {}
  }
  async function refresh() {
    for (const n of names) {
      try {
        if (lists[n] && Date.now() - fs.statSync(file(n)).mtimeMs < 8 * 3600000)
          continue;
        const res = await require("electron").net.fetch(
          "https://raw.githubusercontent.com/hagezi/dns-blocklists/main/wildcard/" +
            n +
            "-onlydomains.txt",
          {
            credentials: "omit",
            redirect: "error",
            cache: "no-store",
            signal: AbortSignal.timeout(30000),
          },
        );
        if (!res.ok || !res.body) continue;
        const chunks = [];
        let bytes = 0;
        for await (const chunk of res.body) {
          if ((bytes += chunk.length) > 6000000) throw Error("size");
          chunks.push(chunk);
        }
        const text = Buffer.concat(chunks).toString("utf8");
        const index = domainIndex(text);
        if (lists[n] && index.size < lists[n].size / 2) continue;
        await fs.promises.writeFile(file(n) + ".tmp", text);
        await fs.promises.rename(file(n) + ".tmp", file(n));
        lists[n] = index;
        cache.clear();
      } catch {
        console.warn("Недоступно обновление фильтра", n);
      }
    }
  }
  if (
    !process.env.ALLIANCE_TEST_PROFILE ||
    process.env.ALLIANCE_TEST_FILTER_FETCH === "1"
  ) {
    setTimeout(refresh, 2500).unref();
    setInterval(refresh, 3600000).unref();
  }
  const fallback = new Set(
    "doubleclick.net googlesyndication.com googleadservices.com googletagservices.com adservice.google.com adsystem.amazon.com amazon-adsystem.com ads.yahoo.com adfox.ru an.yandex.ru mc.yandex.ru ad.mail.ru admixer.net criteo.com criteo.net adroll.com adsrvr.org adform.net pubmatic.com rubiconproject.com smartadserver.com openx.net taboola.com outbrain.com scorecardresearch.com hotjar.com google-analytics.com".split(
      " ",
    ),
  );
  const hostname = (url) => {
    try {
      return new URL(url).hostname.replace(/\.+$/, "");
    } catch {
      return "";
    }
  };
  function category(name) {
    if (cache.has(name)) return cache.get(name);
    let result = "";
    for (
      let tail = name;
      tail.includes(".");
      tail = tail.slice(tail.indexOf(".") + 1)
    ) {
      if (lists["tif.mini"]?.has(tail)) {
        result = "threat";
        break;
      }
      if (fallback.has(tail) || lists.light?.has(tail)) result = "ad";
    }
    if (cache.size >= 4096) cache.clear();
    cache.set(name, result);
    return result;
  }
  function record(wc, kind) {
    if (!wc || wc.isDestroyed()) return;
    if (!counts.has(wc)) counts.set(wc, { ad: 0, threat: 0 });
    counts.get(wc)[kind]++;
  }
  session
    .fromPartition("alliance-icons")
    .webRequest.onBeforeRequest(
      { urls: ["http://*/*", "https://*/*"] },
      (d, done) => {
        if (tor.blocked()) return done({ cancel: true });
        const name = hostname(d.url),
          kind = category(name);
        done({
          cancel: kind === "threat" || (kind === "ad" && !exceptions.has(name)),
        });
      },
    );
  const adPath =
    /(?:^|\/)(?:pagead|gampad|adserver|adservice|adsbygoogle|prebid|adverts?|ad-banner|ads?\/serve|api\/stats\/ads)(?:[/.?_-]|$)/i;
  sites.webRequest.onBeforeRequest(
    { urls: ["http://*/*", "https://*/*", "ws://*/*", "wss://*/*"] },
    (d, done) => {
      if (tor.blocked()) return done({ cancel: true });
      const wc = d.webContents;
      let reason = "";
      try {
        const url = new URL(d.url),
          name = url.hostname.replace(/\.+$/, "");
        const kind = category(name);
        const main = d.resourceType === "mainFrame";
        if (kind === "threat" || (main && (url.username || url.password)))
          reason = "threat";
        else if (
          !main &&
          (kind === "ad" ||
            adPath.test(url.pathname) ||
            (["script", "image", "subFrame", "media"].includes(
              d.resourceType,
            ) &&
              /(?:^|\/)(?:ads?|adslot|adverts|advertising|adverts?[-_]banner)(?:\/|\.(?:js|html?|png|gif|webp|jpe?g)$)/i.test(
                url.pathname,
              )) ||
            (name === "www.facebook.com" && url.pathname === "/tr/"))
        ) {
          const top = hostname(wc?.getURL() || d.referrer);
          if (!exceptions.has(top)) reason = "ad";
        }
        if (reason) record(wc, reason);
        if (reason && main && wc && !wc.isDestroyed()) {
          const tab = wc.id;
          setImmediate(() => {
            if (!host.isDestroyed() && !wc.isDestroyed())
              host.send("event", "blocked", { tab, url: d.url });
          });
        }
      } catch {}
      done({ cancel: !!reason });
    },
  );
  const cosmetic = `ins.adsbygoogle,[id^="div-gpt-ad-"],[data-ad-slot][data-ad-client],.ad-banner,.ad-container,.advertisement,.ad-placeholder,[class~="ad-unit"],iframe[src*="doubleclick.net"],ytd-ad-slot-renderer,ytd-promoted-sparkles-web-renderer,ytd-in-feed-ad-layout-renderer,ytd-display-ad-renderer,#player-ads,.ytp-ad-overlay-container {display:none!important}`;
  ipcMain.on("page-edited", (e) => {
    if (e.sender.hostWebContents === host) edited.add(e.sender);
  });
  ipcMain.handle("guard", async (e, { action, id, url, mode }) => {
    if (e.sender !== host || e.senderFrame !== host.mainFrame) return null;
    const wc = id ? require("electron").webContents.fromId(id) : null;
    if (
      id &&
      (!wc ||
        wc.hostWebContents !== host ||
        wc.session !== sites ||
        wc.getURL() !== url)
    )
      return null;
    const name = wc ? hostname(url) : "";
    if (action === "mode" && modes.includes(mode)) {
      fs.writeFileSync(modeFile + ".tmp", mode);
      fs.renameSync(modeFile + ".tmp", modeFile);
      selectedMode = mode;
    }
    if (action === "sleep") {
      if (
        !wc ||
        isActive(wc) ||
        wc.isLoading() ||
        wc.isCurrentlyAudible() ||
        wc.isDevToolsOpened() ||
        edited.has(wc) ||
        busy.has(wc) ||
        mediaGrants.has(wc) ||
        wc.navigationHistory.length() > 1
      )
        return false;
      try {
        const safe = await Promise.all(
          wc.mainFrame.framesInSubtree.map((f) =>
            f.executeJavaScript(
              `!document.pictureInPictureElement && !document.querySelector('[contenteditable=true]') &&
          !Array.from(document.querySelectorAll('input,textarea')).some(x=>x.type!=='hidden'&&(x.value!==x.defaultValue||x.checked!==x.defaultChecked)) &&
          !Array.from(document.querySelectorAll('audio,video')).some(x=>!x.paused&&!x.ended) && (window===top||(!scrollY&&!scrollX))`,
            ),
          ),
        );
        if (!safe.every((v) => v === true) || wc.isDestroyed()) return false;
        const scroll =
          await wc.mainFrame.executeJavaScript("[scrollX,scrollY]");
        return (
          Array.isArray(scroll) &&
          scroll.length === 2 &&
          scroll.every(Number.isFinite) &&
          !wc.isDestroyed() &&
          wc.getURL() === url &&
          !isActive(wc) &&
          !edited.has(wc) &&
          !mediaGrants.has(wc) &&
          !busy.has(wc) &&
          !wc.isCurrentlyAudible() &&
          !wc.isLoading() && { scroll }
        );
      } catch {
        return false;
      }
    }
    if (action === "toggle" && name) {
      const next = new Set(exceptions);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      fs.writeFileSync(settings + ".tmp", JSON.stringify([...next]));
      fs.renameSync(settings + ".tmp", settings);
      exceptions = next;
    }
    return {
      name,
      enabled: !exceptions.has(name),
      runningMode,
      selectedMode,
      ad: counts.get(wc)?.ad || 0,
      threat: counts.get(wc)?.threat || 0,
      ads: lists.light?.size || 0,
      threats: lists["tif.mini"]?.size || 0,
    };
  });
  sites.on("will-download", (_, item, wc) => {
    if (!wc) return;
    busy.set(wc, (busy.get(wc) || 0) + 1);
    item.once("done", () => {
      const n = busy.get(wc) - 1;
      if (n) busy.set(wc, n);
      else busy.delete(wc);
    });
  });
  return {
    attach(wc) {
      wc.on("did-navigate", () => {
        edited.delete(wc);
      });
      wc.on("dom-ready", () => {
        if (!exceptions.has(hostname(wc.getURL())))
          wc.insertCSS(cosmetic, { cssOrigin: "user" }).catch(() => {});
      });
    },
    blockPopup(wc, url) {
      const kind = category(hostname(url));
      if (
        kind === "threat" ||
        (kind === "ad" && !exceptions.has(hostname(wc.getURL())))
      ) {
        record(wc, kind);
        return true;
      }
      return false;
    },
  };
}

// Browser-only transport. Keep the signed update compatible with the original
// launcher: the optional Tor client lives in the profile, outside the bundle.
function setupTor({ host, sites, fs, send }) {
  const { spawn, execFile } = require("node:child_process"),
    { createHash } = require("node:crypto");
  const version = "16.0.4",
    archiveHash =
      "a604c095282582fb7a466a47c945715f0ea148cbe8bbfe71a070970c702dbbd9",
    clientHash =
      "67a4e82af0ff88e04d0cda06d185ce9f140001f182d485295f6e0442925abf43";
  const root = app.getPath("userData"),
    marker = path.join(root, "tor-on"),
    folder = path.join(root, "tor-client"),
    exe = path.join(folder, "tor", "tor.exe");
  const countryFile = path.join(root, "tor-country.txt");
  const countries =
    "US NL DE SE AT FR RO NO CH PL SG DK FI BA IT CZ IS UA BG HU GB ZA HK ID CA MD LT MY RS VN HR TW CL EE PE VG NZ AZ SC AU JP ES CR MX SI LU TR AE CY IL KR BE BD".split(
      " ",
    );
  let selected = "auto";
  try {
    const saved = fs.readFileSync(countryFile, "utf8").trim();
    if (countries.includes(saved)) selected = saved;
  } catch {}
  const geoFiles = {
    geoip: "7a86edc26ee017a58775a5370b0d27274203288c860134aae23b7fc6ca35801b",
    geoip6: "f0ebeade3ff4859d5508654417be7dfd6e93c6570f9aa491399a95c46199e263",
  };
  const icons = session.fromPartition("alliance-icons");
  let test;
  const waiting = new Set();
  const trusted = async (dir) => {
    try {
      for (const [file, expected] of [
        ["tor/tor.exe", clientHash],
        ...Object.entries(geoFiles).map(([n, h]) => ["data/" + n, h]),
      ]) {
        const hash = createHash("sha256");
        for await (const chunk of fs.createReadStream(path.join(dir, file)))
          hash.update(chunk);
        if (hash.digest("hex") !== expected) return false;
      }
      return true;
    } catch {
      return false;
    }
  };
  let state = {
    selected,
    countries,
    phase: fs.existsSync(marker) ? "starting" : "off",
    message: "",
    progress: 0,
  };
  const blocked = () => state.phase !== "off" && state.phase !== "on";
  let attempt,
    child,
    closing = false,
    queue = Promise.resolve();
  function report(phase, message = "", progress = 0, details = {}) {
    state = { phase, message, progress, selected, countries, ...details };
    if (!closing) send("tor-state", state);
    if (!closing && !blocked()) {
      for (const fn of waiting) queueMicrotask(fn);
      waiting.clear();
    }
  }
  function applyRTC(wc) {
    wc.setWebRTCIPHandlingPolicy(
      state.phase === "off" ? "default" : "disable_non_proxied_udp",
    );
  }
  function updateRTC() {
    for (const wc of require("electron").webContents.getAllWebContents())
      if (wc.hostWebContents === host && wc.session === sites) applyRTC(wc);
  }
  async function configure(port) {
    test ??= session.fromPartition("alliance-tor-probe");
    const sessions = [sites, icons, test];
    const config = port
      ? {
          mode: "fixed_servers",
          proxyRules: "socks5://127.0.0.1:" + port,
          proxyBypassRules: "<-loopback>",
        }
      : { mode: "system" };
    await Promise.all(
      sessions.map(async (s) => {
        await s.setProxy(config);
        await s.closeAllConnections();
        if (port) {
          const route = await s.resolveProxy("https://check.torproject.org/");
          if (route !== "SOCKS5 127.0.0.1:" + port) throw Error("route");
        }
      }),
    );
  }
  async function install(signal) {
    if (await trusted(folder)) return;
    signal.throwIfAborted();
    report("download", "Загрузка Tor · 24 МБ");
    const archive = "tor-expert-bundle-windows-x86_64-" + version + ".tar.gz";
    const temp = await fs.promises.mkdtemp(path.join(root, "tor-setup-"));
    const packed = path.join(temp, "bundle.tar.gz");
    try {
      let verified = false;
      for (const base of [
        "https://dist.torproject.org/torbrowser/",
        "https://archive.torproject.org/tor-package-archive/torbrowser/",
      ]) {
        try {
          const response = await require("electron").net.fetch(
            base + version + "/" + archive,
            {
              credentials: "omit",
              redirect: "error",
              cache: "no-store",
              signal: AbortSignal.any([signal, AbortSignal.timeout(90000)]),
            },
          );
          if (!response.ok || !response.body) continue;
          const hash = createHash("sha256");
          let size = 0;
          const output = await fs.promises.open(packed, "w");
          try {
            for await (const chunk of response.body) {
              size += chunk.length;
              if (size > 30000000) throw Error("size");
              hash.update(chunk);
              await output.writeFile(chunk);
            }
          } finally {
            await output.close();
          }
          if (hash.digest("hex") !== archiveHash) throw Error("integrity");
          verified = true;
          break;
        } catch (err) {
          signal.throwIfAborted();
          if (err.message === "integrity") throw err;
        }
      }
      if (!verified) throw Error("download");
      await require("node:util").promisify(execFile)(
        path.join(process.env.SystemRoot, "System32", "tar.exe"),
        [
          "-xf",
          packed,
          "tor/tor.exe",
          "data/geoip",
          "data/geoip6",
          "docs/tor.txt",
          "docs/libevent.txt",
          "docs/openssl.txt",
          "docs/zlib.txt",
        ],
        { cwd: temp, windowsHide: true, signal, timeout: 30000 },
      );
      const binary = path.join(temp, "tor", "tor.exe");
      if (!(await trusted(temp))) throw Error("integrity");
      signal.throwIfAborted();
      await fs.promises.mkdir(path.dirname(exe), { recursive: true });
      await fs.promises.mkdir(path.join(folder, "data"), { recursive: true });
      for (const n of Object.keys(geoFiles))
        await fs.promises.rename(
          path.join(temp, "data", n),
          path.join(folder, "data", n),
        );
      await fs.promises.cp(path.join(temp, "docs"), path.join(folder, "docs"), {
        recursive: true,
      });
      await fs.promises.rename(binary, exe);
    } finally {
      await fs.promises
        .rm(temp, { recursive: true, force: true, maxRetries: 3 })
        .catch(() => {});
    }
  }
  function stop() {
    const old = child;
    child = null;
    if (old && old.exitCode === null && !old.killed) old.kill();
  }
  function start(signal) {
    return new Promise((resolve, reject) => {
      let port = 0,
        pending = "";
      const proc = (child = spawn(
        exe,
        [
          "-f",
          "NUL",
          "--ignore-missing-torrc",
          "--DataDirectory",
          path.join(folder, "state"),
          "--GeoIPFile",
          path.join(folder, "data", "geoip"),
          "--GeoIPv6File",
          path.join(folder, "data", "geoip6"),
          ...(selected === "auto"
            ? []
            : ["--ExitNodes", "{" + selected.toLowerCase() + "}"]),
          "--SocksPort",
          "auto",
          "--ClientOnly",
          "1",
          "--AvoidDiskWrites",
          "1",
          "--SafeSocks",
          "1",
          "--Log",
          "notice stdout",
          "--__OwningControllerProcess",
          String(process.pid),
        ],
        { cwd: folder, windowsHide: true, stdio: ["ignore", "pipe", "ignore"] },
      ));
      const timer = setTimeout(() => reject(Error("timeout")), 100000);
      const cancel = () => {
        clearTimeout(timer);
        reject(Error("cancel"));
      };
      signal.addEventListener("abort", cancel, { once: true });
      proc.once("error", () => {
        clearTimeout(timer);
        reject(Error("client"));
      });
      proc.once("exit", () => {
        clearTimeout(timer);
        if (proc !== child || closing) return;
        child = null;
        if (state.phase === "on") {
          report("failed", "Связь с Tor потеряна. Запросы сайтов остановлены.");
          queue = queue.then(() => configure(1)).catch(() => {});
        }
        reject(Error("client"));
      });
      proc.stdout.setEncoding("utf8");
      proc.stdout.on("data", (chunk) => {
        if (proc !== child || signal.aborted) return;
        pending += chunk;
        const lines = pending.split("\n");
        pending = lines.pop().slice(-2048);
        for (const line of lines) {
          const listen = /Socks listener listening on port (\d+)/i.exec(line);
          if (listen) port = Number(listen[1]);
          const boot = /Bootstrapped (\d+)%/.exec(line);
          if (!boot) continue;
          const percent = Number(boot[1]);
          if (percent === 100) {
            clearTimeout(timer);
            if (port > 0 && port <= 65535) resolve(port);
            else reject(Error("client"));
          } else report("starting", "Подключение к Tor", percent);
        }
      });
    });
  }
  // Tor ships sorted IP ranges. Read a few rows at a time without retaining
  // the databases in memory or disclosing the exit address to another service.
  async function locate(ip) {
    const ipv4 = require("node:net").isIP(ip) === 4;
    function number(value) {
      if (ipv4)
        return value.includes(".")
          ? value.split(".").reduce((n, v) => n * 256 + Number(v), 0)
          : Number(value);
      const [a, b = ""] = new URL("http://[" + value + "]/").hostname
        .slice(1, -1)
        .split("::");
      const left = a ? a.split(":") : [],
        right = b ? b.split(":") : [];
      return [
        ...left,
        ...Array(8 - left.length - right.length).fill("0"),
        ...right,
      ]
        .map((h) => h.padStart(4, "0"))
        .join("");
    }
    const target = number(ip),
      buf = Buffer.alloc(256);
    const f = await fs.promises.open(
      path.join(folder, "data", ipv4 ? "geoip" : "geoip6"),
      "r",
    );
    try {
      let lo = 0,
        hi = (await f.stat()).size;
      while (lo < hi) {
        const mid = Math.floor((lo + hi) / 2),
          pos = Math.max(0, mid - 128);
        const { bytesRead } = await f.read(buf, 0, buf.length, pos);
        const data = buf.toString("ascii", 0, bytesRead);
        const start = data.lastIndexOf("\n", mid - pos - 1) + 1;
        let end = data.indexOf("\n", mid - pos);
        if (end < 0) end = bytesRead;
        const row = data.slice(start, end).trim();
        if (!row || row.startsWith("#")) {
          lo = pos + end + 1;
          continue;
        }
        const [first, last, code] = row.split(",");
        if (target < number(first)) hi = pos + start;
        else if (target > number(last)) lo = pos + end + 1;
        else return /^[A-Z]{2}$/.test(code) ? code : "";
      }
      return "";
    } finally {
      await f.close();
    }
  }
  async function probe(signal) {
    const reply = await test.fetch("https://check.torproject.org/api/ip", {
      credentials: "omit",
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.any([signal, AbortSignal.timeout(30000)]),
    });
    if (!reply.ok) throw Error("check");
    const { IsTor, IP } = await reply.json();
    if (IsTor !== true || !require("node:net").isIP(IP))
      throw Error("invalidExit");
    const country = await locate(IP);
    signal.throwIfAborted();
    if (!child) throw Error("client");
    if (selected !== "auto" && country !== selected) throw Error("country");
    return { ip: IP, country, checkedAt: Date.now() };
  }
  async function connect(signal) {
    try {
      await configure(1);
      signal.throwIfAborted();
      await install(signal);
      signal.throwIfAborted();
      report("starting", "Подключение к Tor");
      const port = await start(signal);
      signal.throwIfAborted();
      report("checking", "Проверка маршрута Tor");
      await configure(port);
      const exit = await probe(signal);
      signal.throwIfAborted();
      report("on", "Tor подключён. Обновите уже открытые страницы.", 0, exit);
    } catch (err) {
      stop();
      if (signal.aborted || closing) return;
      await configure(1).catch(() => {});
      if (signal.aborted) return;
      const message =
        {
          integrity: "Проверка файлов Tor не прошла.",
          download: "Не удалось загрузить Tor.",
          client: "Клиент Tor остановлен.",
          timeout: "Tor не смог подключиться вовремя.",
          route: "Не удалось настроить прокси.",
          country:
            "Страна выхода не совпала. Выберите другую страну или автоматический режим.",
        }[err.message] ||
        (selected === "auto"
          ? "Не удалось подтвердить соединение с Tor."
          : "Нет подтверждённого выхода в выбранной стране. Попробуйте другую.");
      report("failed", message + " Запросы сайтов остановлены.");
    }
  }
  function enable() {
    if (closing) return;
    attempt = new AbortController();
    const { signal } = attempt;
    report("starting", "Подключение к Tor");
    updateRTC();
    queue = queue.then(() => connect(signal));
  }
  function disable() {
    report("stopping", "Отключение Tor");
    attempt?.abort();
    stop();
    queue = queue
      .then(async () => {
        await configure(0);
        fs.rmSync(marker, { force: true });
        report("off", "Tor выключен");
        updateRTC();
      })
      .catch(() =>
        report("failed", "Не удалось вернуть системное подключение."),
      );
  }
  ipcMain.on("tor-initial", (e) => {
    e.returnValue =
      e.sender === host && e.senderFrame === host.mainFrame ? state : null;
  });
  ipcMain.handle("tor-toggle", (e, action, code) => {
    if (e.sender !== host || e.senderFrame !== host.mainFrame) return;
    if (
      action === "country" &&
      (code === "auto" || countries.includes(code)) &&
      code !== selected &&
      ["on", "off", "failed"].includes(state.phase)
    ) {
      fs.writeFileSync(countryFile + ".tmp", code);
      fs.renameSync(countryFile + ".tmp", countryFile);
      selected = code;
      if (state.phase === "off") report("off");
      else {
        attempt?.abort();
        stop();
        enable();
      }
    } else if (
      action === "refresh" &&
      state.phase === "on" &&
      !state.refreshing
    ) {
      const { signal } = attempt;
      const last = {
        ip: state.ip,
        country: state.country,
        checkedAt: state.checkedAt,
      };
      report("on", "", 0, { ...last, refreshing: true });
      queue = queue.then(async () => {
        try {
          const exit = await probe(signal);
          if (!signal.aborted && child) report("on", "", 0, exit);
        } catch (err) {
          if (signal.aborted || !child) return;
          if (!["invalidExit", "country"].includes(err.message)) {
            report("on", "", 0, { ...last, stale: true });
            return;
          }
          report("checking", "Перепроверка маршрута");
          stop();
          await configure(1).catch(() => {});
          if (!signal.aborted)
            report(
              "failed",
              "Проверка выхода не удалась. Запросы сайтов остановлены.",
            );
        }
      });
    } else if (action === "on" && ["off", "failed"].includes(state.phase)) {
      fs.writeFileSync(marker, "1");
      enable();
    } else if (action === "off" && !["off", "stopping"].includes(state.phase))
      disable();
    return state;
  });
  app.once("before-quit", () => {
    closing = true;
    attempt?.abort();
    stop();
  });
  host.once("destroyed", () => {
    closing = true;
    attempt?.abort();
    stop();
  });
  if (state.phase !== "off") enable();
  return {
    blocked,
    applyRTC,
    whenConnected(fn) {
      if (blocked()) waiting.add(fn);
      else fn();
    },
  };
}
