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
  const gestures = new WeakMap();
  ipcMain.on("faceit-action", (e) => {
    const wc = e.sender;
    if (
      wc.hostWebContents === host &&
      wc.session === sites &&
      e.senderFrame === wc.mainFrame &&
      faceit(wc.getURL())
    )
      gestures.set(wc, performance.now());
  });
  function activeFaceit(wc) {
    return (
      !!wc &&
      !wc.isDestroyed() &&
      wc.isFocused() &&
      faceit(wc.getURL()) &&
      performance.now() - gestures.get(wc) < 5000
    );
  }
  function allowCopy(wc, permission, origin, details) {
    return (
      permission === "clipboard-sanitized-write" &&
      details.isMainFrame &&
      activeFaceit(wc) &&
      faceit(origin) &&
      new URL(origin).origin === new URL(wc.getURL()).origin
    );
  }
  async function connect(wc, link) {
    if (!activeFaceit(wc) || !/^steam:/i.test(link)) return;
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
  sites.setPermissionCheckHandler(allowCopy);
  sites.setPermissionRequestHandler(async (wc, type, cb, details) => {
    if (!wc || wc.isDestroyed() || !wc.isFocused()) return cb(false);
    if (type === "clipboard-sanitized-write")
      return cb(allowCopy(wc, type, details.requestingUrl, details));
    if (type === "openExternal") {
      cb(false);
      if (faceit(details.requestingUrl)) void connect(wc, details.externalURL);
      return;
    }
    if (type === "fullscreen") return cb(true);
    if (
      type !== "media" ||
      !details.isMainFrame ||
      !wc.getURL().startsWith("https://")
    )
      return cb(false);
    const origin = new URL(wc.getURL()).origin;
    const devices = (details.mediaTypes || [])
      .map((k) => (k === "audio" ? "микрофон" : "камеру"))
      .join(" и ");
    if (!devices) return cb(false);
    const { response } = await dialog.showMessageBox(win, {
      type: "question",
      title: "Alliance",
      message: "Разрешить сайту " + origin + " использовать " + devices + "?",
      buttons: ["Запретить", "Разрешить один раз"],
      cancelId: 0,
      defaultId: 0,
    });
    cb(
      response === 1 &&
        !wc.isDestroyed() &&
        wc.getURL().startsWith(origin + "/"),
    );
  });
  sites.on("will-download", (event, item) => {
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
    wc.on("did-navigate", () => gestures.delete(wc));
    wc.on("will-frame-navigate", (e) => {
      if (/^steam:/i.test(e.url)) {
        e.preventDefault();
        if (e.isMainFrame || faceit(e.initiator?.url)) void connect(wc, e.url);
      }
    });
    wc.setWindowOpenHandler(({ url, disposition }) => {
      if (valid(url)) send("open", url, disposition === "background-tab");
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
  await require("./services")(win, sites, send);
  win.loadFile(path.join(__dirname, "index.html"));
});
app.on("window-all-closed", () => app.quit());
