const $ = (s) => document.querySelector(s),
  act = (a) => $('[data-a="' + a + '"]');
const icon = (n) => (Object.hasOwn(icons, n) ? icons[n] : icons.globe);
const esc = (s) =>
  String(s)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const button = (a, i, label = "", hint = "") =>
  '<button data-a="' +
  a +
  '">' +
  (i ? icon(i) : "") +
  label +
  (hint ? "<small>" + hint + "</small>" : "") +
  "</button>";
document
  .querySelectorAll("[data-i]")
  .forEach((el) => el.insertAdjacentHTML("afterbegin", icon(el.dataset.i)));
const engines = {
  Google: "https://www.google.com/search?q=",
  Bing: "https://www.bing.com/search?q=",
  DuckDuckGo: "https://duckduckgo.com/?q=",
};
const themes = [
  ["Сумерки", "#bca7ff", "none"],
  ["Океан", "#84dafa", "hue-rotate(-46deg)"],
  ["Рассвет", "#ffc3af", "hue-rotate(61deg)"],
  ["Графит", "#dfddf0", "grayscale(1)"],
  ["Мята", "#7bffcf", "hue-rotate(-92deg)"],
  ["Сакура", "#ffaddc", "hue-rotate(32deg)"],
];
const state = {
  engine: "Google",
  theme: 0,
  scene: 0,
  accent: "",
  shade: 0,
  speed: 1,
  compact: false,
  autofill: true,
  suggestions: true,
  brand: true,
  google: "",
  clock: true,
  motion: !matchMedia("(prefers-reduced-motion)").matches,
  quick: true,
  history: [],
  marks: [],
  links: [
    ["YouTube", "https://www.youtube.com/", "Youtube"],
    ["Telegram", "https://web.telegram.org/", "Telegram"],
    ["GitHub", "https://github.com/", "Github"],
    ["Discord", "https://discord.com/app", "Discord"],
    ["Spotify", "https://open.spotify.com/", "Spotify"],
  ],
  ...JSON.parse(localStorage.alliance || "{}"),
};
const tabs = [],
  closed = [],
  downloads = [],
  panel = $("aside"),
  url = $("#url");
let route = desktop.torInitial;
const regionNames = new Intl.DisplayNames(["ru"], { type: "region" });
function countryName(code) {
  return code === "auto"
    ? "Автоматически"
    : code
      ? regionNames.of(code)
      : "Не определена";
}
const waitingForTor = () => route.phase !== "on" && route.phase !== "off";
function displayRoute(data, announce = true) {
  route = data;
  const el = $("#torSwitch"),
    phase = data.phase;
  el.dataset.phase = phase;
  el.disabled = phase === "stopping";
  el.setAttribute("aria-checked", String(phase !== "off"));
  el.querySelector("span").textContent =
    phase === "failed" ? "Tor !" : data.progress ? data.progress + "%" : "Tor";
  const details = $("#torDetails");
  details.innerHTML =
    (phase === "on" && data.country ? esc(data.country) : "") +
    icon("chevron-down");
  details.title =
    phase === "on"
      ? countryName(data.country) +
        " · " +
        data.ip +
        " · Проверить IP или сменить страну"
      : "Страна выхода Tor · " + countryName(data.selected);
  el.title =
    phase === "off"
      ? "Включить Tor для сайтов Alliance. Первый запуск скачает 24 МБ. Системный IP не меняется."
      : phase === "on"
        ? "Tor для сайтов включён · Нажмите, чтобы отключить"
        : phase === "failed"
          ? data.message + " · Настройки Tor"
          : data.message + " · Нажмите для отключения";
  if (!announce) return;
  if (phase === "failed" && !menu) torPanel();
  if (!waitingForTor()) {
    for (const t of tabs)
      if (t.waiting && t.url) {
        t.waiting = false;
        if (phase === "on") navigate(t.url, t, true);
        else {
          t.err =
            "Tor выключен. Нажмите «Повторить», чтобы открыть сайт через обычное подключение.";
          if (t === current) render();
        }
      }
    if (data.message) toast(data.message);
  }
  if (menu === "torPanel") torPanel();
}
function torPanel() {
  const phase = route.phase;
  const options = [
    "auto",
    ...route.countries
      .slice()
      .sort((a, b) => countryName(a).localeCompare(countryName(b), "ru")),
  ]
    .map(
      (code) =>
        '<option value="' +
        code +
        '" ' +
        (route.selected === code ? "selected" : "") +
        ">" +
        esc(countryName(code)) +
        (code === "auto" ? "" : " · " + code) +
        "</option>",
    )
    .join("");
  show(
    "torPanel",
    "Прокси Tor",
    '<label class="tor-label" for="torCountry">Страна выхода</label><select id="torCountry" ' +
      (!["on", "off", "failed"].includes(phase) ? "disabled" : "") +
      ">" +
      options +
      "</select>" +
      (phase === "on"
        ? '<div class="tor-exit"><div class="row">' +
          icon("globe") +
          "<strong>" +
          esc(countryName(route.country)) +
          '</strong><small>Подключено</small></div><div class="row"><code id="torIP">' +
          esc(route.ip) +
          '</code><button data-a="torCopy" title="Копировать IP" aria-label="Копировать IP">' +
          icon("copy") +
          '</button></div><div class="row"><small>Проверено в ' +
          new Date(route.checkedAt).toLocaleTimeString("ru-RU") +
          "</small>" +
          (route.refreshing
            ? "<small>Проверка…</small>"
            : button("torRefresh", "refresh-cw", "Проверить IP")) +
          "</div></div>" +
          (route.stale
            ? "<p>Сервис проверки недоступен. Показаны последние полученные данные.</p>"
            : "")
        : '<p role="status">' +
          esc(phase === "off" ? "Tor выключен" : route.message) +
          (route.progress ? " · " + route.progress + "%" : "") +
          "</p>") +
      (phase === "failed"
        ? button("torRetry", "refresh-cw", "Повторить подключение")
        : "") +
      (phase === "stopping"
        ? ""
        : button(
            phase === "off" ? "tor" : "torOff",
            "globe",
            phase === "off" ? "Включить Tor" : "Выключить Tor",
          )) +
      (phase === "on"
        ? "<p>Показан IP выхода по данным Tor Check. Другие сайты могут видеть другой адрес. При смене страны Tor переподключится.</p>"
        : "<p>При первом подключении или обновлении базы стран Alliance скачает пакет Tor (24 МБ). Выбор сохранится после перезапуска.</p>") +
      "<p>Tor работает только для сайтов Alliance. Переключение может прервать звонки и загрузки. Выбор одной страны ограничивает число доступных узлов.</p>",
  );
  $("#torCountry").onchange = async (e) => {
    const code = e.target.value;
    try {
      await desktop.tor("country", code);
    } catch {
      torPanel();
      toast("Не удалось сохранить страну Tor");
    }
  };
}
displayRoute(route, false);
let current,
  menu = "",
  timer,
  drag;
let historyTimer,
  searchRevision = 0;
function flushHistory() {
  if (!historyTimer) return;
  clearTimeout(historyTimer);
  historyTimer = 0;
  localStorage.alliance = JSON.stringify(state);
}
function historyChanged() {
  searchRevision++;
  if (!historyTimer) historyTimer = setTimeout(flushHistory, 400);
}
window.addEventListener("pagehide", flushHistory);
window.addEventListener("beforeunload", flushHistory);
function save() {
  clearTimeout(historyTimer);
  historyTimer = 0;
  searchRevision++;
  localStorage.alliance = JSON.stringify(state);
  window.dispatchEvent(new Event("alliance-save"));
}
function toast(msg) {
  $("#toast").textContent = msg;
  $("#toast").hidden = false;
  clearTimeout(timer);
  timer = setTimeout(() => ($("#toast").hidden = true), 2300);
}
function clock() {
  const d = new Date();
  $("#clock").innerHTML =
    d.toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" }) +
    "<small>" +
    d.toLocaleDateString("ru-RU", {
      weekday: "long",
      day: "numeric",
      month: "long",
    }) +
    "</small>";
}
let clockTimer;
function syncClock() {
  clearTimeout(clockTimer);
  if (document.hidden || !state.clock || $("#home").hidden) return;
  clock();
  clockTimer = setTimeout(syncClock, 60020 - (Date.now() % 60000));
}
document.addEventListener("visibilitychange", syncClock);
function customize() {
  const [, accent, filter] = themes[state.theme];
  paint(state, accent);
  $("canvas").style.filter = filter;
  document.body.classList.toggle("still", !state.motion);
  if ($("#clock").hidden === state.clock) {
    $("#clock").hidden = !state.clock;
    syncClock();
  }
  $("#links").hidden = !state.quick;
  if (act("engine").dataset.engine !== state.engine) {
    act("engine").innerHTML = icon(state.engine);
    act("engine").dataset.engine = state.engine;
  }
  act("engine").title = state.engine + " · Сменить поиск";
  if (
    !lastLinks ||
    lastLinks.length !== state.links.length ||
    lastLinks.some((l, i) => l !== state.links[i])
  ) {
    drawLinks();
    lastLinks = state.links.slice();
  }
}
let lastLinks;
function address(s, onlyURL = false) {
  s = s.trim();
  if (!s) return "";
  if (
    /^(https?:\/\/|localhost[:/]|(\[[\da-f:]+\]|[^\s/:?#]+\.[^\s/:?#]+|localhost)([:/?#]|$))/i.test(
      s,
    )
  ) {
    try {
      const u = new URL(
        /^https?:\/\//i.test(s)
          ? s
          : (/^(localhost|127\.|\[::1\])/.test(s) ? "http://" : "https://") + s,
      );
      if (/^https?:$/.test(u.protocol) && !u.username && !u.password)
        return u.href;
    } catch {}
  }
  return onlyURL
    ? ""
    : engines[state.engine] +
        encodeURIComponent(s) +
        (state.engine === "Google" && state.google
          ? "&authuser=" + encodeURIComponent(state.google)
          : "");
}
function drawTabs(changed = current) {
  scheduleSession();
  updateStrip(changed);
}
let shownView,
  activeGuest = 0;
const toolbar = {
  home: $("#home"),
  back: act("back"),
  next: act("next"),
  star: act("star"),
  security: $("#security"),
  reload: act("reload"),
};
function storeId(url) {
  return (
    /^https:\/\/chromewebstore\.google\.com\/detail\/(?:[^/?#]+\/)?([a-p]{32})(?:[/?#]|$)/.exec(
      url,
    )?.[1] || ""
  );
}
function render() {
  drawTabs();
  refreshPasswordOffer();
  const t = current,
    v = t.view;
  if (toolbar.home.hidden !== !!t.url) {
    toolbar.home.hidden = !!t.url;
    if (sceneShown >= 0) showLandscape(state.scene);
    syncClock();
  }
  const visible = t.url && !t.err ? v : null;
  const id = visible && t.ready ? visible.getWebContentsId() : 0;
  if (activeGuest !== id) {
    activeGuest = id;
    desktop.control("active", id);
  }
  if (shownView !== visible) {
    if (shownView) shownView.hidden = true;
    if (visible) visible.hidden = false;
    shownView = visible;
  }
  if ($("#error").hidden !== !t.err) $("#error").hidden = !t.err;
  if (t.err)
    $("#error").innerHTML =
      (t.waiting
        ? "<h2>Ожидание Tor</h2><p>"
        : "<h2>Не удалось открыть страницу</h2><p>") +
      esc(t.err) +
      "</p>" +
      (t.waiting
        ? button("torPanel", "", "Состояние подключения")
        : button("reload", "", "Повторить"));
  if (document.activeElement !== url && url.value !== t.url) url.value = t.url;
  const storeButton = $("#storeAction");
  const idStore = storeId(t.url);
  storeButton.hidden = !idStore;
  if (idStore && storeButton.dataset.item !== idStore) {
    storeButton.dataset.item = idStore;
    if (typeof updateStoreAction === "function") updateStoreAction();
  }
  $("#appAction").hidden = !/^https:\/\/(?:t\.me|telegram\.me)\/[^/?#]+/i.test(
    t.url,
  );
  toolbar.security.disabled = !t.url || !t.ready || !!t.err;
  const symbol = !t.url
    ? "crown"
    : t.url.startsWith("https:") && !t.err
      ? "sliders-horizontal"
      : "triangle-alert";
  if (toolbar.symbol !== symbol) {
    toolbar.symbol = symbol;
    toolbar.security.innerHTML = icon(symbol);
  }
  toolbar.star.classList.toggle(
    "saved",
    !!t.url && state.marks.some((m) => m.url === t.url),
  );
  if (toolbar.star.disabled !== !t.url) toolbar.star.disabled = !t.url;
  if (toolbar.back.disabled !== !t.url) toolbar.back.disabled = !t.url;
  const forward = !!t.ready && (!t.url || t.forward);
  if (toolbar.next.disabled !== !forward) toolbar.next.disabled = !forward;
  if (toolbar.loading !== !!t.loading) {
    toolbar.loading = !!t.loading;
    toolbar.reload.innerHTML = icon(t.loading ? "x" : "rotate-cw");
    toolbar.reload.title = t.loading ? "Остановить" : "Обновить";
  }
  if (document.title !== t.title + " — Alliance")
    document.title = t.title + " — Alliance";
}
function select(t) {
  hide();
  document.activeElement.blur();
  if (current) current.lastUsed = Date.now();
  t.lastUsed = Date.now();
  t.asleep = false;
  current = t;
  if (t.url && !t.view) navigate(t.url, t, true);
  else render();
  t.node.scrollIntoView({ block: "nearest", inline: "nearest" });
  if (t.url && !t.err) t.view.focus();
}
function create(href = "", bg = false) {
  const t = { title: "Новая вкладка", url: "", lastUsed: Date.now() };
  tabs.push(t);
  if (!bg) select(t);
  if (href) navigate(href, t);
  else if (bg) drawTabs(t);
}
function closeTab(j) {
  const [t] = tabs.splice(j, 1);
  if (t.url) {
    closed.push(t.url);
    if (closed.length > 30) closed.shift();
  }
  t.view?.remove();
  if (!tabs.length) create();
  else if (t === current) select(tabs[Math.min(j, tabs.length - 1)]);
  else drawTabs();
}
function navigate(href, t = current, restoring = false) {
  if (!/^https?:\/\//i.test(href)) return;
  hide();
  document.activeElement.blur();
  const dest = new URL(href);
  if (
    !restoring &&
    state.google &&
    dest.protocol === "https:" &&
    [
      "mail.google.com",
      "drive.google.com",
      "myaccount.google.com",
      "calendar.google.com",
      "docs.google.com",
      "photos.google.com",
      "meet.google.com",
    ].includes(dest.hostname) &&
    dest.pathname === "/" &&
    !dest.search
  )
    dest.searchParams.set("authuser", state.google);
  href = dest.href;
  t.favicons = [];
  t.iconRevision = 0;
  t.url = href;
  if (!restoring) t.title = new URL(href).hostname;
  t.err = "";
  t.loading = true;
  t.waiting = waitingForTor();
  if (t.waiting) {
    t.err = "Страница откроется после подключения или отключения Tor.";
    t.loading = false;
    if (t === current) render();
    else drawTabs(t);
    return;
  }
  if (t.ready) {
    t.forward = false;
    t.view.setAudioMuted(!!t.muted);
    t.view.loadURL(href).catch(() => {});
    render();
    return;
  }
  t.forward = false;
  t.view?.remove();
  const v = (t.view = document.createElement("webview"));

  v.hidden = t !== current;
  if (t.muted) v.setAttribute("muted", "");
  v.partition = "persist:sites";
  v.setAttribute("allowpopups", "");
  const on = (name, fn) =>
    v.addEventListener(name, (e) => {
      if (t.view !== v || !tabs.includes(t)) return;
      fn(e);
      if (!tabs.includes(t)) return;
      if (
        t.ready &&
        [
          "did-navigate",
          "did-navigate-in-page",
          "did-stop-loading",
          "dom-ready",
        ].includes(name)
      )
        t.forward = v.canGoForward();
      if (name === "page-favicon-updated" || name === "page-title-updated") {
        updateTab(t);
        if (name === "page-title-updated") {
          if (t === current) document.title = t.title + " — Alliance";
          scheduleSession();
        }
      } else if (t === current) render();
      else drawTabs(t);
    });
  v.addEventListener("ipc-message", (e) => {
    if (e.channel === "alliance-field" && current === t && t.view === v)
      offerFields(e.args[0]);
  });

  on("dom-ready", () => {
    t.ready = true;
    v.setAudioMuted(!t.url || !!t.muted);
    if (
      t.url &&
      t === current &&
      !menu &&
      document.activeElement === document.body
    )
      v.focus();
  });
  on("media-started-playing", () => {
    t.playing = true;
  });
  on("media-paused", () => {
    t.playing = false;
  });
  on("did-start-loading", () => {
    if (t === current) closeOffers();
    t.loading = true;
    t.err = "";
  });
  on("did-stop-loading", () => {
    t.loading = false;
    const saved = t.wakeScroll;
    delete t.wakeScroll;
    if (saved && saved.url === t.url && t.ready && !t.err) {
      v.executeJavaScript(
        "if(!scrollY&&!scrollX)scrollTo(" + saved.scroll.join(",") + ")",
      ).catch(() => {});
    }
  });
  function visited(e) {
    if (!/^https?:/.test(e.url) || e.isMainFrame === false) return;
    if (!t.url) {
      t.previous = { url: e.url, title: new URL(e.url).hostname };
      return;
    }
    t.url = e.url;
    t.err = "";
    t.title = new URL(e.url).hostname;
    state.history = [
      { url: t.url, title: t.title, time: Date.now() },
      ...state.history.filter((m) => m.url !== t.url),
    ].slice(0, 500);
    historyChanged();
  }
  on("did-navigate", (e) => {
    if (t === current && menu === "site") hide();
    t.favicons = [];
    t.iconRevision = 0;
    visited(e);
  });
  on("page-favicon-updated", (e) => {
    if (!t.url || !e.favicons?.length) return;
    t.favicons = e.favicons.filter((src) => src.length < 700000).slice(0, 4);
    t.iconRevision = (t.iconRevision || 0) + 1;
  });
  on("did-navigate-in-page", (e) => {
    const old = t.title;
    visited(e);
    t.title = old;
  });
  on("page-title-updated", (e) => {
    if (!t.url || !e.title || t.err) return;
    t.title = e.title.slice(0, 250);
    const m = state.history.find((m) => m.url === t.url);
    if (m && m.title !== t.title) {
      m.title = t.title;
      historyChanged();
    }
  });
  on("did-fail-load", (e) => {
    if (/^(steam|tg|discord|spotify):/i.test(e.validatedURL)) return;
    if (e.isMainFrame && e.errorCode !== -3 && t.url) {
      if (t === current && menu === "site") hide();
      t.err =
        e.errorCode === -20
          ? "Alliance заблокировал адрес. Он найден в списке угроз или содержит скрытые данные входа."
          : e.errorDescription;
      t.loading = false;
    }
  });
  on("render-process-gone", () => {
    t.ready = false;
    t.err = "Процесс страницы завершился";
  });
  on("close", () => closeTab(tabs.indexOf(t)));
  v.src = href;
  $("#pages").append(v);
  if (t === current) render();
  else drawTabs(t);
}
function home() {
  current.waiting = false;
  if (current.url) {
    current.previous = { url: current.url, title: current.title };
    if (current.ready) current.view.setAudioMuted(true);
  }
  Object.assign(current, {
    url: "",
    title: "Новая вкладка",
    err: "",
    loading: false,
  });
  $("#q").value = "";
  select(current);
}
function bookmark() {
  if (!current.url) return;
  const j = state.marks.findIndex((m) => m.url === current.url);
  if (j < 0) state.marks.unshift({ title: current.title, url: current.url });
  else state.marks.splice(j, 1);
  save();
  render();
  toast(j < 0 ? "Закладка добавлена" : "Закладка удалена");
}
let menuTab;
function hide() {
  menuTab = null;
  panel.classList.remove("tabMenu");
  siteRevision++;
  panel.classList.remove("site-panel");
  toolbar.security.setAttribute("aria-expanded", "false");
  closeOffers();
  if (!menu) return;
  menu = "";
  panel.hidden = true;
  panel.innerHTML = "";
  refreshPasswordOffer();
}
function show(name, title, html) {
  panel.classList.toggle("tabMenu", name === "tabMenu");
  panel.classList.toggle("site-panel", name === "site");
  toolbar.security.setAttribute("aria-expanded", String(name === "site"));
  menu = name;
  refreshPasswordOffer();
  panel.hidden = false;
  panel.innerHTML =
    '<div class="row"><h2>' +
    title +
    "</h2>" +
    button("hide", "x") +
    "</div>" +
    html;
  panel.scrollTop = 0;
}
function library(type) {
  const list = state[type];
  show(
    type,
    type === "marks" ? "Закладки" : "История",
    list.length
      ? '<input id="filter" placeholder="Поиск">' +
          list
            .map(
              (m, j) =>
                '<div class="row record" title="' +
                esc(m.url) +
                '">' +
                button(
                  "visit:" + j,
                  null,
                  "<span>" +
                    esc(m.title) +
                    "<small>" +
                    esc(new URL(m.url).hostname) +
                    (m.time
                      ? " · " + new Date(m.time).toLocaleDateString("ru-RU")
                      : "") +
                    "</small></span>",
                ) +
                button("remove:" + j, "trash-2") +
                "</div>",
            )
            .join("") +
          (type === "history"
            ? button("erase", "trash-2", "Очистить историю")
            : "")
      : "<p>Здесь пока пусто</p>",
  );
  if ($("#filter"))
    $("#filter").oninput = (e) =>
      panel
        .querySelectorAll(".record")
        .forEach(
          (el) =>
            (el.hidden = !(el.textContent + el.title)
              .toLowerCase()
              .includes(e.target.value.toLowerCase())),
        );
}
function downloadList() {
  show(
    "downloads",
    "Загрузки",
    downloads
      .map(
        (d, j) =>
          '<div class="row">' +
          button(
            "reveal:" + j,
            d.status === "completed" ? "folder" : "download",
            "<span>" +
              esc(d.name) +
              "<small>" +
              {
                completed: "Показать в папке",
                cancelled: "Отменено",
                interrupted: "Прервано",
                progressing: (d.received / 1048576).toFixed(1) + " МБ",
              }[d.status] +
              "</small></span>",
          ) +
          (d.status === "progressing" ? button("cancel:" + j, "x") : "") +
          "</div>",
      )
      .join("") || "<p>В этом сеансе загрузок нет</p>",
  );
}
function settings() {
  const pos = menu === "custom" ? panel.scrollTop : 0;
  show(
    "custom",
    "Настройки",
    startupOptions() +
      '<p>Тема новой вкладки</p><div class="row">' +
      themes
        .map(
          ([n, c], j) =>
            '<button class="swatch ' +
            (state.theme === j ? "selected" : "") +
            '" title="' +
            n +
            '" data-a="theme:' +
            j +
            '" style="background:linear-gradient(155deg,#17192b,' +
            c +
            ')"></button>',
        )
        .join("") +
      "</div><p>" +
      themes[state.theme][0] +
      "</p><hr>" +
      sceneOptions() +
      [
        ["suggestions", "Подсказки при поиске"],
        ["autofill", "Заполнение форм"],
        ["compact", "Компактные вкладки"],
        ["brand", "Логотип Alliance"],
        ["motion", "Анимации"],
        ["clock", "Часы и дата"],
        ["quick", "Быстрые ссылки"],
      ]
        .map(([k, l]) =>
          button("toggle:" + k, state[k] ? "check" : "square", l),
        )
        .join("") +
      button("engine", "search", "Поиск", state.engine) +
      "<hr>" +
      button("clear", "trash-2", "Удалить cookie и кеш сайтов"),
  );
  panel.scrollTop = pos;
}
const editor = $("#linkEditor");
editor.oncancel = (e) => e.preventDefault();
let editedLinks;
function edit(j) {
  if (editor.open) return;
  hide();
  editedLinks = JSON.stringify(state.links);
  const [name = "", href = ""] = state.links[j] || [];
  $("#linkHeading").textContent = name ? "Изменить ссылку" : "Добавить ссылку";
  $("#name").value = name;
  $("#href").value = href;
  $("#saveLink").dataset.a = "submit:" + j;
  $("#removeLink").setAttribute("aria-pressed", "false");
  $("#name").disabled = $("#href").disabled = false;
  $("#removeLink").hidden = !name;
  $("#removeLink").dataset.a = "delete:" + j;
  $("#removeLink").innerHTML = icon("trash-2") + "Удалить";
  editor.querySelector("p").hidden = true;
  editor.showModal();
  $("#name").focus();
}
function linkError(message) {
  const msg = editor.querySelector("p");
  msg.textContent = message;
  msg.hidden = false;
}
let siteRevision = 0,
  siteChanged = false;
async function sitePanel(command) {
  const t = current;
  if (!t.ready || !t.url || t.err) return;
  const revision = ++siteRevision;
  const [, action = "main", device, value] = command.split(":");
  const { origin, host } = new URL(t.url);
  if (command === "site") siteChanged = false;
  const data = await desktop.site({
    origin,
    id: t.view.getWebContentsId(),
    action,
    device,
    value,
  });
  if (
    revision !== siteRevision ||
    t !== current ||
    !t.url ||
    origin !== new URL(t.url).origin
  )
    return;
  if (!data) {
    hide();
    return toast("Дождитесь загрузки сайта");
  }
  if (action === "clear") {
    hide();
    toast("Данные сайта удалены");
    t.view.reload();
    return;
  }
  if (
    action === "set" ||
    action === "reset" ||
    (action === "frameCamera" && value === "off")
  )
    siteChanged = true;
  if (action === "frameCamera" && value === "on") siteChanged = false;
  const { secure, permissions, count } = data;
  const names = { video: "Камера", audio: "Микрофон" };
  const labels = { allow: "Разрешить", block: "Запретить", ask: "Спрашивать" };
  const row = (a, i, label) =>
    button("site:" + a, i, label, icon("chevron-right"));
  const back = button("site:main", "arrow-left", "Назад");
  const link = secure ? "Соединение защищено" : "Соединение не защищено";
  const lock = secure ? "lock-keyhole" : "triangle-alert";
  function control(k) {
    const allowed = permissions[k] === "allow";
    const name = names[k],
      glyph =
        (k === "video" ? "video" : "mic") +
        (permissions[k] === "block" ? "-off" : "");
    return (
      '<div class="device">' +
      button("site:device:" + k, glyph, name) +
      '<button class="toggle" role="switch" aria-label="' +
      name +
      '" aria-checked="' +
      allowed +
      '" title="' +
      labels[permissions[k] || "ask"] +
      '" data-a="site:set:' +
      k +
      ":" +
      (allowed ? "block" : "allow") +
      '"></button>' +
      '<button class="detail" aria-label="Настроить доступ — ' +
      name +
      '" data-a="site:device:' +
      k +
      '">' +
      icon("chevron-right") +
      "</button></div>"
    );
  }
  const embedded = data.embedded
    .map(
      ({ site, allowed }) =>
        "<p>Камера для " +
        esc(site) +
        "</p>" +
        button(
          "site:frameCamera:" +
            encodeURIComponent(site) +
            ":" +
            (allowed ? "off" : "on"),
          allowed ? "video-off" : "video",
          allowed ? "Отозвать доступ" : "Разрешить на этой странице",
        ) +
        (allowed ? "<p>Повторите попытку без перезагрузки страницы.</p>" : ""),
    )
    .join("");
  const controls = secure
    ? control("video") +
      control("audio") +
      embedded +
      '<button class="reset" data-a="site:reset">Сбросить разрешения</button>'
    : "<p>Alliance блокирует камеру и микрофон на страницах HTTP.</p>";
  let html;
  switch (action) {
    case "connection":
      html =
        back +
        "<h3>" +
        icon(lock) +
        link +
        "</h3><p>" +
        esc(origin) +
        "</p><p>" +
        (secure
          ? "Браузер открыл страницу по HTTPS. Соединение с сайтом зашифровано. Перед вводом пароля проверьте адрес сайта."
          : "Страница открыта по HTTP без шифрования. Не вводите здесь пароли и данные карт.") +
        "</p>";
      break;
    case "cookies":
      html =
        back +
        "<h3>Файлы cookie и данные сайта</h3><p>Cookie для этой страницы — " +
        count +
        "</p><p>Очистка удалит cookie и локальные данные. Вы можете выйти из аккаунта на сайте и связанных поддоменах. Страница перезагрузится.</p>" +
        button("site:clear", "trash-2", "Удалить данные сайта");
      break;
    case "device":
      html =
        back +
        "<h3>" +
        names[device] +
        "</h3>" +
        Object.entries(labels)
          .map(([k, label]) =>
            button(
              "site:set:" + device + ":" + k,
              (permissions[device] || "ask") === k ? "check" : "circle",
              label,
            ),
          )
          .join("");
      break;
    case "settings":
      html =
        back +
        "<h3>Разрешения сайта</h3>" +
        controls +
        "<hr>" +
        row("cookies", "cookie", "Файлы cookie и данные сайта");
      break;
    case "about":
      html =
        back +
        "<h3>Об этой странице</h3><p>" +
        esc(t.title) +
        '</p><p class="page-url">' +
        esc(t.url) +
        "</p>" +
        row("connection", lock, link);
      break;
    default:
      html =
        row("connection", lock, link) +
        "<hr>" +
        controls +
        "<hr>" +
        row("cookies", "cookie", "Файлы cookie и данные сайта") +
        row("settings", "settings", "Настройки сайта") +
        "<hr>" +
        row("about", "info", "Об этой странице");
      if (siteChanged)
        html +=
          "<p>Чтобы применить изменения к открытому сеансу, перезагрузите вкладки сайта.</p>" +
          button("reload", "rotate-cw", "Перезагрузить страницу");
  }
  panel.style.setProperty(
    "--site-left",
    toolbar.security.getBoundingClientRect().left + "px",
  );
  show("site", esc(host), html);
}
let sleeping = false;
const sleepDelay = () =>
  localStorage.sleepDelay === "0"
    ? 0
    : localStorage.sleepDelay === "30"
      ? 30
      : 10;
async function sleepTabs(force = false) {
  if (sleeping) return 0;
  sleeping = true;
  let count = 0;
  try {
    for (const t of [...tabs]) {
      const v = t.view,
        href = t.url,
        used = t.lastUsed;
      if (
        !v ||
        !t.ready ||
        t === current ||
        t.offer ||
        !href ||
        t.err ||
        t.loading ||
        t.keep ||
        (!force && (!sleepDelay() || Date.now() - used < sleepDelay() * 60000))
      )
        continue;
      try {
        const safe = await Promise.race([
          desktop.guard({
            action: "sleep",
            id: v.getWebContentsId(),
            url: href,
          }),
          new Promise((resolve) => setTimeout(() => resolve(false), 1200)),
        ]);
        if (
          !safe ||
          !tabs.includes(t) ||
          t === current ||
          t.view !== v ||
          t.lastUsed !== used ||
          t.loading ||
          t.offer ||
          t.keep ||
          t.url !== href
        )
          continue;
        t.view = null;
        if (safe.scroll.some(Boolean))
          t.wakeScroll = { url: href, scroll: safe.scroll };
        t.ready = false;
        t.asleep = true;
        v.remove();
        updateTab(t);
        count++;
      } catch {}
    }
    return count;
  } finally {
    sleeping = false;
  }
}
setInterval(() => {
  if (sleepDelay()) sleepTabs();
}, 60000);
async function guardPanel(action, mode) {
  const tab = current;
  if (action === "nap") {
    const n = await sleepTabs(true);
    toast(
      n ? "Выгружено вкладок — " + n : "Нет вкладок для безопасной выгрузки",
    );
    if (menu !== "guard") return;
  }
  if (action === "delay")
    localStorage.sleepDelay = { 10: 30, 30: 0, 0: 10 }[sleepDelay()];
  if (action === "keep") tab.keep = !tab.keep;
  const id =
    tab.ready && tab.url && !tab.err ? tab.view.getWebContentsId() : null;
  const url = tab.url;
  const result = await desktop.guard({ action, id, url, mode });
  if (current !== tab || tab.url !== url) return;
  if (!result) return toast("Дождитесь загрузки страницы");
  const { name, enabled, ad, threat, ads, threats } = result;
  const modes = {
    standard: "Обычный",
    balanced: "Баланс",
    compact: "Экономия",
  };
  const details = {
    standard: "Стандартное распределение процессов Chromium.",
    balanced:
      "Вкладки одного сайта могут делить процесс. При его сбое они могут закрыться вместе.",
    compact:
      "Общий процесс для вкладок одного сайта и экономный режим Chromium. Тяжёлые страницы могут работать медленнее.",
  };
  const fmt = (n) => n.toLocaleString("ru-RU");
  show(
    "guard",
    "Защита и память",
    '<div class="guard-summary">' +
      icon("shield-check") +
      "<div><strong>" +
      esc(name || "Alliance") +
      "</strong><p>" +
      (threats
        ? "Проверка угроз активна"
        : "Базовый режим · база угроз недоступна") +
      "</p></div></div>" +
      (name
        ? '<div class="guard-stats"><div><b>' +
          fmt(ad) +
          "</b>Реклама и трекеры</div><div><b>" +
          fmt(threat) +
          "</b>Угрозы</div></div><p>Запросы за время работы вкладки</p>" +
          button(
            "guard:toggle",
            enabled ? "check" : "square",
            "Блокировка рекламы",
            enabled ? "Вкл" : "Выкл",
          ) +
          (action === "toggle"
            ? button("reload", "rotate-cw", "Обновить страницу")
            : "")
        : "") +
      "<p>HaGeZi · " +
      (ads ? fmt(ads) + " рекламных доменов" : "встроенные правила") +
      (threats ? " и " + fmt(threats) + " доменов угроз" : "") +
      "</p><hr>" +
      '<fieldset class="memory-modes"><legend>Память загруженных вкладок</legend>' +
      Object.entries(modes)
        .map(
          ([key, label]) =>
            '<button data-a="guard:mode:' +
            key +
            '" aria-pressed="' +
            (result.selectedMode === key) +
            '">' +
            label +
            "</button>",
        )
        .join("") +
      "</fieldset><p>" +
      details[result.selectedMode] +
      "</p>" +
      (result.selectedMode !== result.runningMode
        ? '<p class="mode-notice">Сейчас выбран режим «' +
          modes[result.runningMode] +
          "». Изменения вступят в силу после перезапуска Alliance.</p>"
        : "") +
      button(
        "guard:delay",
        "clock-3",
        "Усыплять вкладки",
        sleepDelay() ? sleepDelay() + " мин" : "Выкл",
      ) +
      (name
        ? button(
            "guard:keep",
            tab.keep ? "check" : "square",
            "Не усыплять эту вкладку",
          )
        : "") +
      button("guard:nap", "moon", "Освободить память") +
      "<p>Спящих вкладок — " +
      tabs.filter((t) => t.asleep).length +
      ". При выборе страница загрузится заново.</p>",
  );
}
function run(action) {
  if (action === "torRefresh")
    return desktop.tor("refresh").catch(() => toast("Ошибка проверки IP"));
  if (action === "torCopy" && route.ip)
    return navigator.clipboard.writeText(route.ip).then(
      () => toast("IP скопирован"),
      () => toast("Не удалось скопировать IP"),
    );
  if (action === "torPanel") {
    torPanel();
    if (route.phase === "on" && Date.now() - route.checkedAt > 60000)
      run("torRefresh");
    return;
  }
  if (action === "tor" && route.phase === "failed") return torPanel();
  if (action === "tor" || action === "torRetry" || action === "torOff") {
    const enable =
      action === "torRetry" || (action === "tor" && route.phase === "off");
    if (enable) torPanel();
    desktop
      .tor(enable ? "on" : "off")
      .catch(() => toast("Не удалось изменить подключение Tor"));
    return;
  }
  if (action === "guard" || action.startsWith("guard:")) {
    const [, sub, mode] = action.split(":");
    guardPanel(sub || "info", mode).catch(() =>
      toast("Не удалось открыть защиту"),
    );
    return;
  }
  if (action === "site" || action.startsWith("site:")) {
    sitePanel(action).catch(() =>
      toast("Не удалось получить или изменить настройки сайта"),
    );
    return;
  }
  if (featureAction(action)) return;
  const [a, arg] = action.split(":"),
    j = Number(arg),
    t = current,
    v = t.view;
  switch (a) {
    case "muteTab":
    case "tabSound":
    case "tabCopy":
    case "tabClose": {
      const target = a === "muteTab" ? tabs[j] : menuTab;
      hide();
      if (!tabs.includes(target)) return;
      const index = tabs.indexOf(target);
      if (a === "tabClose") return closeTab(index);
      if (a === "tabCopy") {
        const clone = {
          url: target.url,
          title: target.title,
          muted: !!target.muted,
          lastUsed: Date.now(),
        };
        tabs.splice(index + 1, 0, clone);
        return select(clone);
      }
      target.muted = !target.muted;
      if (target.ready) target.view.setAudioMuted(!target.url || target.muted);
      drawTabs(target);
      return;
    }
    case "tab":
      select(tabs[j]);
      break;
    case "closeTab":
      closeTab(j);
      break;
    case "new":
      create();
      url.focus();
      break;
    case "back":
      if (t.ready && v.canGoBack()) v.goBack();
      else home();
      break;
    case "next":
      if (!t.url && t.previous) {
        Object.assign(t, t.previous);
        v.setAudioMuted(!!t.muted);
        select(t);
      } else if (t.ready && v.canGoForward()) v.goForward();
      break;
    case "home":
      home();
      break;
    case "reload":
      if (t.err) navigate(t.url);
      else if (!t.url) home();
      else if (t.ready) t.loading ? v.stop() : v.reload();
      break;
    case "star":
      bookmark();
      break;
    case "link":
      navigate(state.links[j][1]);
      break;
    case "add":
      edit(state.links.length);
      break;
    case "cancelLink":
      editor.close();
      break;
    case "submit": {
      if (editedLinks !== JSON.stringify(state.links))
        return linkError(
          "Список ссылок изменился. Отмените правку и откройте ссылку заново.",
        );
      if ($("#removeLink").getAttribute("aria-pressed") === "true") {
        state.links.splice(j, 1);
        save();
        customize();
        editor.close();
        break;
      }
      const label = $("#name").value.trim(),
        href = address($("#href").value, true);
      if (!label || !href) return linkError("Укажите название и адрес сайта");
      state.links[j] = [
        label,
        href,
        state.links[j]?.[1] === href ? state.links[j][2] : null,
      ];
      save();
      customize();
      editor.close();
      quickNodes.get(state.links[j]).scrollIntoView({
        block: "nearest",
        behavior: state.motion ? "smooth" : "instant",
      });
      break;
    }
    case "delete": {
      const remove = $("#removeLink"),
        marked = remove.getAttribute("aria-pressed") !== "true";
      remove.setAttribute("aria-pressed", String(marked));
      remove.innerHTML =
        icon(marked ? "rotate-cw" : "trash-2") +
        (marked ? "Вернуть ссылку" : "Удалить");
      $("#name").disabled = $("#href").disabled = marked;
      if (marked) linkError("При сохранении ссылка будет удалена.");
      else editor.querySelector("p").hidden = true;
      break;
    }
    case "menu":
      show(
        a,
        "Alliance",
        button("new", "plus", "Новая вкладка", "Ctrl+T") +
          button(
            "torPanel",
            "globe",
            "Прокси Tor",
            route.phase === "on" ? "Вкл" : route.phase === "off" ? "Выкл" : "…",
          ) +
          button("profile", "circle-user-round", "Профиль Google") +
          button("vault", "key-round", "Пароли") +
          button("contact", "user-round", "Автозаполнение") +
          button("extensions", "puzzle", "Расширения") +
          button("cloud", "cloud", "Синхронизация") +
          button("updatesPanel", "refresh-cw", "Обновления") +
          "<hr>" +
          button("marks", "star", "Закладки") +
          button("history", "history", "История", "Ctrl+H") +
          button("downloads", "download", "Загрузки", "Ctrl+J") +
          "<hr>" +
          button("find", "search", "Найти на странице", "Ctrl+F") +
          button("full", "maximize", "На весь экран", "F11") +
          button("custom", "settings", "Настройки"),
      );
      break;
    case "tabs":
      show(
        a,
        "Вкладки",
        tabs
          .map((tab, i) =>
            button(
              "tab:" + i,
              tab === t ? "check" : "globe",
              "<span>" + esc(tab.title) + "</span>",
            ),
          )
          .join("") +
          (closed.length
            ? button("restore", "history", "Вернуть закрытую", "Ctrl+Shift+T")
            : ""),
      );
      break;
    case "restore":
      if (closed.length) create(closed.pop());
      break;
    case "startup":
      if (arg === "site") {
        showStartSite();
        break;
      }
      setStartup(arg);
      settings();
      break;
    case "startCurrent":
      $("#startSite").value = current.url;
      break;
    case "startSave": {
      const href = address($("#startSite").value, true);
      if (!href) {
        toast("Введите адрес сайта");
        break;
      }
      setStartup("site", href);
      settings();
      break;
    }
    case "custom":
      settings();
      break;
    case "toggle":
      state[arg] = !state[arg];
      save();
      customize();
      settings();
      break;
    case "theme":
      state.theme = j;
      state.accent = "";
      save();
      customize();
      settings();
      break;
    case "engine":
      show(
        a,
        "Поисковая система",
        Object.keys(engines)
          .map((k) =>
            button("choose:" + k, k === state.engine ? "check" : "globe", k),
          )
          .join(""),
      );
      break;
    case "choose":
      state.engine = arg;
      save();
      customize();
      hide();
      break;
    case "history":
    case "marks":
      library(a);
      break;
    case "visit":
      navigate(state[menu][j].url);
      break;
    case "remove":
      state[menu].splice(j, 1);
      save();
      render();
      library(menu);
      break;
    case "erase":
    case "clear":
      show(
        a,
        "Подтверждение",
        "<p>" +
          (a === "erase"
            ? "Удалить всю историю посещений?"
            : "После очистки потребуется заново войти на сайты.") +
          "</p>" +
          button("confirm", "trash-2", "Удалить") +
          button("hide", "x", "Отмена"),
      );
      break;
    case "confirm":
      if (menu === "erase") {
        state.history = [];
        closed.length = 0;
        save();
        library("history");
      } else {
        desktop.control("clear");
        hide();
      }
      break;
    case "downloads":
      downloadList();
      break;
    case "reveal":
    case "cancel":
      desktop.control(a, downloads[j].id);
      break;
    case "find":
      if (!t.ready || !t.url) return toast("Сначала откройте сайт");
      show(
        a,
        "Поиск на странице",
        '<input placeholder="Введите текст и нажмите Enter">',
      );
      panel.querySelector("input").focus();
      break;
    case "hide":
      if (menu === "find" && t.ready) v.stopFindInPage("clearSelection");
      hide();
      break;
    default:
      hide();
      desktop.control(a);
  }
}
document.addEventListener("click", (e) => {
  const cmd = e.target.closest("[data-a]")?.dataset.a;
  if (editor.open) {
    if (cmd && editor.contains(e.target)) run(cmd);
    return;
  }
  if (cmd && cmd === menu) return hide();
  if (!panel.contains(e.target)) hide();
  if (cmd) run(cmd);
});
window.addEventListener("blur", () => {
  if (document.activeElement?.tagName === "WEBVIEW") hide();
});
panel.onkeydown = (e) => {
  if (e.key === "Enter") {
    if (menu === "edit") panel.querySelector(".primary").click();
    if (menu === "find" && e.target.value)
      current.view.findInPage(e.target.value, { forward: !e.shiftKey });
  }
};
$("#links").oncontextmenu = (e) => {
  const b = e.target.closest("button");
  if (b?.dataset.a.startsWith("link:")) edit(+b.dataset.a.split(":")[1]);
};
$("#tabs").oncontextmenu = (e) => {
  const node = e.target.closest(".tab");
  if (!node) return;
  e.preventDefault();
  hide();
  menuTab = tabs.find((t) => t.node === node);
  if (!menuTab) return;
  show(
    "tabMenu",
    "Вкладка",
    button(
      "tabSound",
      menuTab.muted ? "volume-2" : "volume-x",
      menuTab.muted ? "Включить звук" : "Отключить звук",
    ) +
      button("tabCopy", "copy", "Дублировать вкладку") +
      button("tabClose", "x", "Закрыть вкладку"),
  );
  panel.style.setProperty(
    "--tab-left",
    Math.max(6, Math.min(innerWidth - 270, e.clientX - 14)) + "px",
  );
  panel.focus();
};
$("#tabs").onauxclick = (e) => {
  const b = e.target.closest(".tab");
  if (e.button === 1 && b) closeTab(+b.dataset.a.split(":")[1]);
};
$("#tabs").onwheel = (e) => ($("#tabs").scrollLeft += e.deltaY);
for (const id of ["bar", "search"])
  $("#" + id).onsubmit = (e) => {
    e.preventDefault();
    const el = e.target.querySelector("input"),
      href = address(el.value);
    if (href) {
      el.value = "";
      navigate(href);
    }
  };
url.onfocus = () => url.select();
url.onblur = () => (url.value = current.url);
desktop.listen((kind, data, bg) => {
  if (kind === "tor-state") {
    displayRoute(data);
    return;
  }
  if (kind === "blocked") {
    const t = tabs.find((tab) => {
      try {
        return tab.view?.getWebContentsId() === data.tab;
      } catch {
        return false;
      }
    });
    if (!t) return;
    t.err =
      "Alliance заблокировал переход на " +
      new URL(data.url).hostname +
      ". Адрес найден в списке угроз или содержит скрытые данные входа.";
    t.loading = false;
    if (current === t) {
      hide();
      render();
    }
    return;
  }
  if (kind === "navigate-history") {
    if (!editor.open && !act(data).disabled) act(data).click();
    return;
  }
  if (kind === "vault-offer") {
    const tab = tabs.find(
      (t) => t.ready && t.view?.getWebContentsId() === data.tab,
    );
    if (tab) {
      tab.offer = data;
      closeOffers();
      refreshPasswordOffer();
    }
    return;
  }
  if (kind === "vault-dismiss") {
    for (const t of tabs) if (t.offer?.token === data) t.offer = null;
    refreshPasswordOffer();
    return;
  }
  if (kind === "open") create(data, bg);
  if (kind === "query")
    create(
      engines[state.engine] +
        encodeURIComponent(data) +
        (state.engine === "Google" && state.google
          ? "&authuser=" + encodeURIComponent(state.google)
          : ""),
    );
  if (kind === "max") act("max").innerHTML = icon(data ? "copy" : "square");
  if (kind === "cleared") {
    savedIcons.clear();
    siteIcons.clear();
    faviconCache.clear();
    localStorage.removeItem("linkIcons");
    toast("Данные сайтов удалены");
  }
  if (kind === "notice") toast(data);
  if (kind === "download") {
    const i = downloads.findIndex((d) => d.id === data.id);
    if (i < 0) downloads.unshift(data);
    else downloads[i] = data;
    if (menu === "downloads") downloadList();
    else if (data.status === "completed") toast("Загрузка завершена");
  }
  if (kind !== "key" || editor.open) return;
  const cmd = {
    "Ctrl+T": "new",
    "Ctrl+Shift+T": "restore",
    "Ctrl+W": "closeTab:" + tabs.indexOf(current),
    "Ctrl+R": "reload",
    "Ctrl+D": "star",
    "Ctrl+J": "downloads",
    "Ctrl+H": "history",
    "Ctrl+F": "find",
    "Alt+Home": "home",
    "Alt+ArrowLeft": "back",
    "Alt+ArrowRight": "next",
    F5: "reload",
    F11: "full",
  }[data];
  if (cmd) return run(cmd);
  if (data === "Escape") {
    if (!$("#passwordOffer").hidden) {
      $("#declineOffer").click();
      return;
    }
    if (!$("#suggest").hidden) {
      closeOffers();
      return;
    }
    if (menu) return run("hide");
    url.blur();
    desktop.control("escape");
  }
  if (["Ctrl+L", "Ctrl+K"].includes(data)) {
    hide();
    url.focus();
    url.select();
  }
  if (data.endsWith("Tab"))
    select(
      tabs[
        (tabs.indexOf(current) +
          (data.includes("Shift") ? -1 : 1) +
          tabs.length) %
          tabs.length
      ],
    );
  if (/^Ctrl\+[1-9]$/.test(data))
    select(
      tabs[data === "Ctrl+9" ? tabs.length - 1 : +data.at(-1) - 1] || current,
    );
  if (
    current.ready &&
    current.url &&
    ["Ctrl+0", "Ctrl+Equal", "Ctrl+Minus"].includes(data)
  ) {
    const v = current.view,
      z =
        data === "Ctrl+0"
          ? 1
          : Math.max(
              0.3,
              Math.min(
                3,
                v.getZoomFactor() + (data === "Ctrl+Equal" ? 0.1 : -0.1),
              ),
            );
    v.setZoomFactor(z);
    toast(Math.round(z * 100) + " %");
  }
});
const startupModes = {
  resume: "Продолжить прошлый сеанс",
  blank: "Открывать новую вкладку",
  site: "Открывать заданный сайт",
};
let startup = Object.hasOwn(startupModes, localStorage.startupMode)
  ? localStorage.startupMode
  : "resume";
let sessionTimer,
  sessionWarning = false;
function startupOptions() {
  return (
    '<p>При запуске Alliance</p><div class="group" role="group" aria-label="При запуске Alliance">' +
    Object.entries(startupModes)
      .map(([key, label]) =>
        button("startup:" + key, startup === key ? "check" : "square", label),
      )
      .join("") +
    '<p class="startHint">' +
    (startup === "site"
      ? esc(localStorage.startSite || "")
      : startup === "resume"
        ? "Сохранять вкладки и их порядок на этом компьютере."
        : "Не сохранять вкладки после закрытия.") +
    "</p></div><hr>"
  );
}
function showStartSite() {
  show(
    "startSite",
    "Страница при запуске",
    '<p>При каждом запуске откроется только этот сайт.</p><input type="url" id="startSite" autocomplete="off" aria-label="Адрес сайта" placeholder="https://example.com" value="' +
      esc(localStorage.startSite || current.url) +
      '">' +
      (current.url
        ? button("startCurrent", "globe", "Использовать текущую страницу")
        : "") +
      '<div class="row">' +
      button("custom", "arrow-left", "Назад") +
      button("startSave", "check", "Сохранить") +
      "</div>",
  );
  $("#startSite").focus();
  $("#startSite").select();
}
function setStartup(mode, href) {
  if (!Object.hasOwn(startupModes, mode)) return;
  clearTimeout(sessionTimer);
  if (mode !== "resume") localStorage.removeItem("openTabs");
  if (mode === "site") localStorage.startSite = href;
  else localStorage.removeItem("startSite");
  startup = mode;
  localStorage.startupMode = mode;
  if (mode === "resume") writeSession();
}
function sessionURL(value) {
  if (typeof value !== "string" || !/^https?:\/\//i.test(value)) return "";
  try {
    const url = new URL(value);
    return url.username || url.password ? "" : url.href;
  } catch {
    return "";
  }
}
function writeSession() {
  clearTimeout(sessionTimer);
  if (startup !== "resume" || !current || !tabs.length) return;
  try {
    const snapshot = JSON.stringify({
      active: tabs.indexOf(current),
      pages: tabs.map((t) => ({
        url: sessionURL(t.url),
        muted: !!t.muted,
        title: t.title.slice(0, 250),
      })),
    });
    if (localStorage.openTabs !== snapshot) localStorage.openTabs = snapshot;
  } catch {
    if (!sessionWarning)
      toast("Не удалось сохранить вкладки. Проверьте свободное место.");
    sessionWarning = true;
  }
}
function scheduleSession() {
  if (startup !== "resume") return;
  clearTimeout(sessionTimer);
  sessionTimer = setTimeout(writeSession, 250);
}
function launchTabs() {
  if (startup === "site") return create(sessionURL(localStorage.startSite));
  if (startup === "resume") {
    let previous;
    try {
      previous = JSON.parse(localStorage.openTabs || "null");
    } catch {}
    if (Array.isArray(previous?.pages) && previous.pages.length) {
      for (const page of previous.pages) {
        const href = sessionURL(page?.url);
        tabs.push({
          url: href,
          muted: page?.muted === true,
          title: href
            ? typeof page.title === "string" && page.title
              ? page.title.slice(0, 250)
              : new URL(href).hostname
            : "Новая вкладка",
        });
      }
      return select(
        (Number.isInteger(previous.active) && tabs[previous.active]) || tabs[0],
      );
    }
  }
  create();
}
window.addEventListener("beforeunload", writeSession);
window.addEventListener("pagehide", writeSession);
launchTabs();
customize();
syncClock();

function refreshPasswordOffer() {
  const box = $("#passwordOffer"),
    offer = current?.offer;
  box.hidden =
    !offer ||
    !!menu ||
    !current.url.startsWith(offer.origin + "/") ||
    !!current.err;
  if (box.hidden || box.dataset.token === offer.token) return;
  box.dataset.token = offer.token;
  $("#offerTitle").textContent = offer.update
    ? "Обновить пароль?"
    : "Сохранить пароль?";
  $("#offerSite").textContent = offer.origin;
  $("#offerUser").textContent = offer.user;
  $("#acceptOffer").textContent = offer.update ? "Обновить" : "Сохранить";
  for (const action of ["acceptOffer", "declineOffer"]) {
    $("#" + action).onclick = async (event) => {
      event.stopPropagation();
      if (
        (!event.isTrusted && action === "acceptOffer") ||
        offer !== current.offer
      )
        return;
      box.hidden = true;
      try {
        await request(action, { tab: offer.tab, token: offer.token });
        if (action === "acceptOffer")
          toast(offer.update ? "Пароль обновлён" : "Пароль сохранён");
      } catch (e) {
        toast(e.message);
      }
    };
  }
}
