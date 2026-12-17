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
  sites.setPermissionCheckHandler(() => false);
  sites.setPermissionRequestHandler(async (wc, type, cb, details) => {
    if (!wc || wc.isDestroyed() || !wc.isFocused()) return cb(false);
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
    wc.setWindowOpenHandler(({ url, disposition }) => {
      if (valid(url)) send("open", url, disposition === "background-tab");
      return { action: "deny" };
    });
    for (const ev of ["will-navigate", "will-redirect"])
      wc.on(ev, (e, url) => {
        if (!valid(url)) e.preventDefault();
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
  win.loadFile("index.html");
});
app.on("window-all-closed", () => app.quit());
