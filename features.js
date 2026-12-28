let settingsInfo = {},
  entries = [],
  busy = false,
  syncTime = "",
  syncError = "";
async function request(a, p) {
  const result = await desktop.request(a, p);
  if (result.error) throw Error(result.error);
  return result.value;
}
function profile() {
  show(
    "profile",
    "Профиль Google",
    '<p>Укажите основной адрес для поиска и сервисов Google. Для входа откроется accounts.google.com. Пароль вводите только там.</p><input type="email" placeholder="Имя@gmail.com" id="account" value="' +
      esc(state.google) +
      '">' +
      '<button class="primary" data-a="signin">Войти в Google</button>' +
      button("prefer", "check", "Сделать адрес основным") +
      (state.google
        ? "<p>Основной адрес · " + esc(state.google) + "</p>"
        : "") +
      '<div class="group">' +
      ["Gmail", "Диск", "Календарь", "Аккаунт Google"]
        .map((label, i) => button("service:" + i, "Google", label))
        .join("") +
      "</div>" +
      button("forget", "x", "Сбросить выбор адреса") +
      button("cloud", "cloud", "Синхронизация Alliance") +
      "<p>Адрес служит подсказкой. Google управляет входом и сеансами. Сброс адреса не завершает сеанс.</p>",
  );
}
function updateStoreAction() {
  const b = $("#storeAction");
  const id = storeId(current?.url);
  if (!b.disabled)
    b.textContent =
      id && settingsInfo.extensions?.some((x) => x.id === id)
        ? "Управление"
        : "Установить в Alliance";
}
function extensions() {
  updateStoreAction();
  const site = current.url ? new URL(current.url) : null;
  const dark = site && settingsInfo.darkSites?.includes(site.origin);
  const installed = settingsInfo.extensions.some(
    (x) => x.id === storeId(current.url),
  );
  show(
    "extensions",
    "Расширения",
    (site
      ? '<div class="group nightOption"><p>' +
        esc(site.hostname) +
        "</p>" +
        button(
          "darkSite",
          dark ? "sun" : "moon",
          "Тёмная тема сайта",
          dark ? "Вкл" : "Выкл",
        ) +
        "</div>"
      : "") +
      '<button class="primary" data-a="webStore">' +
      icon("store") +
      "Магазин Chrome</button>" +
      (storeId(current.url) && !installed
        ? button("installStore", "download", "Установить в Alliance")
        : "") +
      button("repeek", "Faceit", "Repeek для FACEIT") +
      button("extension", "plus", "Загрузить распакованное") +
      "<p>В магазине откройте расширение и нажмите «Установить в Alliance» у адреса. Поддерживается часть API Chrome. После изменений обновите сайт.</p>" +
      settingsInfo.extensions
        .map(
          (x, j) =>
            '<div class="group"><p>' +
            esc(x.name) +
            " · " +
            esc(x.version || "") +
            "</p>" +
            (x.enabled && !x.error && x.popup
              ? button("popupExt:" + j, "sliders-horizontal", "Открыть панель")
              : "") +
            '<div class="row">' +
            button(
              "switchExt:" + j,
              x.enabled ? "check" : "square",
              x.error
                ? "Ошибка загрузки"
                : x.enabled
                  ? "Включено"
                  : "Выключено",
            ) +
            button("removeExt:" + j, "trash-2", "Удалить") +
            "</div></div>",
        )
        .join(""),
  );
}
function targetSite() {
  if (
    !current.ready ||
    !current.url.startsWith("https://") ||
    current.err ||
    current.loading
  )
    return null;
  return {
    origin: new URL(current.url).origin,
    tab: current.view.getWebContentsId(),
  };
}
let editingSite;
async function vault() {
  entries = await request("list");
  editingSite = targetSite();
  const origin = editingSite?.origin;
  entries.sort(
    (a, b) => Number(b.origin === origin) - Number(a.origin === origin),
  );
  show(
    "vault",
    "Пароли",
    button(
      "offerSetting",
      settingsInfo.offerPasswords === false ? "square" : "check",
      "Предлагать сохранять пароли",
    ) +
      "<p>Локальное хранилище Windows. Пароли не синхронизируются.</p>" +
      (origin
        ? '<div class="group"><p>' +
          esc(origin) +
          '</p><input id="login" autocomplete="off" placeholder="Логин"><input id="password" autocomplete="new-password" type="password" placeholder="Пароль"><div class="row">' +
          button("generate", "sparkles", "Создать") +
          button("revealPassword", "eye", "Показать") +
          '</div><button data-a="savePass" class="primary">Сохранить или заменить</button></div>'
        : "<p>Откройте HTTPS-сайт, чтобы сохранить или заполнить пароль.</p>") +
      entries
        .map(
          (x, j) =>
            '<div class="row">' +
            button(
              (origin === x.origin ? "fillPass:" : "openPass:") + j,
              origin === x.origin ? "key-round" : "external-link",
              "<span>" +
                esc(x.user) +
                "<small>" +
                esc(x.origin) +
                "</small></span>",
            ) +
            button("deletePass:" + j, "trash-2") +
            "</div>",
        )
        .join("") +
      (entries.length
        ? "<p>Нажмите на запись для перехода к сайту или заполнения открытой формы. Отправьте её самостоятельно.</p>"
        : ""),
  );
}
function cloud() {
  show(
    "cloud",
    "Синхронизация",
    "<p>Выберите одну и ту же общую папку на устройствах, например в OneDrive. Закладки, быстрые ссылки и оформление сохраняются в ней открытым текстом.</p><p>При подключении закладки объединятся, настройки из папки получат приоритет. Пароли, адрес Google, cookie и история остаются на устройстве.</p>" +
      (settingsInfo.folder
        ? '<div class="group"><p>' +
          esc(settingsInfo.folder) +
          "</p><p>" +
          esc(
            syncError ||
              (syncTime ? "Последняя проверка · " + syncTime : "Подключение…"),
          ) +
          "</p></div>" +
          button("sync", "refresh-cw", "Синхронизировать") +
          button("stopSync", "x", "Отключить")
        : button("folder", "folder", "Выбрать папку")),
  );
}
let postponed = "";
function updatePanel() {
  const { source, phase, status, version, checkedAt, updates, available } =
    settingsInfo;
  const working = phase === "checking" || phase === "installing";
  const github = source === "github",
    ready = phase === "ready";
  let content =
    '<div class="group"><p>' +
    (github
      ? "GitHub · FrodenV4/Alliance-Browser"
      : source === "folder"
        ? esc(updates)
        : "Автопроверка отключена") +
    "</p><p>" +
    esc(status || "Проверка при запуске и каждый час.") +
    "</p>";
  if (checkedAt)
    content +=
      "<p>Проверено · " + new Date(checkedAt).toLocaleString("ru-RU") + "</p>";
  content += "</div>";
  if (working) content += '<progress aria-label="Обновление"></progress>';
  else if (ready)
    content +=
      '<p>Сохраните несохранённую работу. Вкладки откроются по вашим настройкам запуска.</p><button class="primary" data-a="restartUpdate">Перезапустить Alliance</button>';
  else {
    if (phase === "auth")
      content += button("githubLogin", "Github", "Войти в GitHub");
    if (github && available && phase !== "auth")
      content +=
        '<button class="primary" data-a="installUpdate">Обновить до ' +
        esc(available) +
        "</button>";
    if (source !== "off")
      content += button("check", "refresh-cw", "Проверить сейчас");
    if (!github)
      content += button("githubUpdates", "Github", "Проверять на GitHub");
    content += button("updates", "folder", "Папка выпусков");
    if (source !== "off")
      content += button("stopUpdates", "x", "Выключить автопроверку");
  }
  content +=
    "<p>Пакет Alliance проверяется по подписи издателя. Для обновления Chromium нужна полная сборка.</p>";
  show("updatesPanel", "Alliance " + esc(version), content);
}
function updateNotice() {
  const { phase, available } = settingsInfo;
  const card = $("#updateCard");
  const key = phase + ":" + available;
  const ready = phase === "ready",
    newer = phase === "available",
    auth = phase === "auth";
  act("menu").classList.toggle("update-dot", ready || newer || auth);
  card.hidden =
    !(ready || newer || auth) || postponed === key || menu === "updatesPanel";
  if (card.hidden) return;
  $("#updateTitle").textContent = ready
    ? "Обновление готово"
    : auth
      ? "Подключите GitHub"
      : "Доступна Alliance " + available;
  $("#updateDetail").textContent = ready
    ? "Новая версия применится при следующем запуске."
    : auth
      ? "Войдите в аккаунт с доступом к Alliance, чтобы получать обновления."
      : "Обновление установится после перезапуска. Открытые вкладки сейчас не закроются.";
  $("#updateAction").textContent = ready
    ? "Подробнее"
    : auth
      ? "Войти"
      : "Обновить";
  $("#updateAction").dataset.a = ready
    ? "updatesPanel"
    : auth
      ? "githubLogin"
      : "installUpdate";
}
desktop.listen((kind, data) => {
  if (kind !== "update-info") return;
  settingsInfo = data;
  updateNotice();
  if (menu === "updatesPanel") updatePanel();
});
async function syncNow() {
  if (quickDrag || editor.open || busy || !settingsInfo.folder) return;
  busy = true;
  try {
    const { history, google, ...prefs } = state;
    const before = JSON.stringify(prefs),
      res = await request("sync", prefs);
    if (!res || !settingsInfo.folder) return;
    const original = JSON.parse(before);
    let changed = false;
    for (const [key, val] of Object.entries(res)) {
      if (
        JSON.stringify(state[key]) === JSON.stringify(original[key]) &&
        JSON.stringify(state[key]) !== JSON.stringify(val)
      ) {
        if (key === "links" && quickDrag) continue;
        state[key] = val;
        changed = true;
      }
    }
    if (changed) {
      save();
      customize();
      render();
      if (menu === "marks") library("marks");
      if (menu === "custom") settings();
    }
    syncTime = new Date().toLocaleTimeString("ru-RU");
    syncError = "";
  } catch (e) {
    syncError = e.message;
  } finally {
    busy = false;
    if (menu === "cloud") cloud();
  }
}
async function feature(a, j) {
  if (a === "webStore")
    return create(
      "https://chromewebstore.google.com/category/extensions?hl=ru",
    );
  if (a === "repeek")
    return create(
      "https://chromewebstore.google.com/detail/repeek-formerly-faceit-en/mokknliiomknodkdmpcellamkopbdmao",
    );
  if (a === "popupExt") return request(a, j);
  if (a === "darkSite") {
    if (!current.url) return;
    settingsInfo = await request(a, new URL(current.url).origin);
    if (menu === "extensions") extensions();
    return;
  }
  if (a === "installStore") {
    const id = storeId(current.url);
    if (!id) return;
    if (settingsInfo.extensions.some((x) => x.id === id)) return extensions();
    const b = $("#storeAction");
    if (b.disabled) return;
    b.disabled = true;
    b.textContent = "Проверка…";
    try {
      settingsInfo = await request(a, id);
      if (settingsInfo.extensions.some((x) => x.id === id)) {
        if (storeId(current.url) === id) extensions();
        toast("Установлено. Обновите вкладку сайта");
      }
    } finally {
      b.disabled = false;
      updateStoreAction();
    }
    return;
  }
  if (a === "later") {
    postponed = settingsInfo.phase + ":" + settingsInfo.available;
    updateNotice();
    return;
  }
  if (a === "githubLogin") {
    postponed = settingsInfo.phase + ":" + settingsInfo.available;
    updateNotice();
    hide();
    create("https://github.com/login?return_to=%2FFrodenV4%2FAlliance-Browser");
    return;
  }
  if (a === "restartUpdate") {
    writeSession();
    flushHistory();
    await request(a);
    return;
  }
  if (
    [
      "installUpdate",
      "check",
      "githubUpdates",
      "updates",
      "stopUpdates",
    ].includes(a)
  ) {
    if (a === "installUpdate" && menu !== "updatesPanel") updatePanel();
    settingsInfo = await request(a);
    if (menu === "updatesPanel") updatePanel();
    updateNotice();
    return;
  }
  switch (a) {
    case "contact":
      return contactEditor();
    case "saveContact":
    case "clearContact": {
      const values = Object.fromEntries(
        [...panel.querySelectorAll("[data-contact]")].map((el) => [
          el.dataset.contact,
          el.value.trim(),
        ]),
      );
      await request("setContact", a === "clearContact" ? {} : values);
      hide();
      toast(a === "clearContact" ? "Данные удалены" : "Данные сохранены");
      return;
    }
    case "scene":
      state.scene = j;
      save();
      customize();
      settings();
      return;
    case "profile":
      return profile();
    case "signin":
    case "prefer": {
      const email = $("#account").value.trim();
      if (!$("#account").checkValidity() || (!email && a === "prefer"))
        return toast("Введите адрес электронной почты");
      state.google = email;
      save();
      customize();
      if (a === "signin")
        create(
          "https://accounts.google.com/AccountChooser?continue=https%3A%2F%2Fmyaccount.google.com%2F" +
            (email ? "&Email=" + encodeURIComponent(email) : ""),
        );
      else {
        profile();
        toast("Основной адрес сохранён");
      }
      return;
    }
    case "forget":
      state.google = "";
      save();
      customize();
      return profile();
    case "service":
      return create(
        [
          "https://mail.google.com/mail/",
          "https://drive.google.com/drive/",
          "https://calendar.google.com/calendar/",
          "https://myaccount.google.com/",
        ][j] +
          (state.google ? "?authuser=" + encodeURIComponent(state.google) : ""),
      );
    case "offerSetting":
      settingsInfo = await request(
        "offerSetting",
        settingsInfo.offerPasswords === false,
      );
      return vault();
    case "vault":
      return vault();
    case "generate": {
      const chars =
        "abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789!@#$%_-";
      const b = crypto.getRandomValues(new Uint8Array(24));
      $("#password").value = Array.from(b, (x) => chars[x % chars.length]).join(
        "",
      );
      return;
    }
    case "revealPassword": {
      const el = $("#password");
      el.type = el.type === "password" ? "text" : "password";
      act(a).innerHTML =
        el.type === "text"
          ? icon("eye-off") + "Скрыть"
          : icon("eye") + "Показать";
      return;
    }
    case "savePass":
      await request(a, {
        ...editingSite,
        user: $("#login").value.trim(),
        pass: $("#password").value,
      });
      toast("Пароль сохранён");
      return vault();
    case "openPass":
      return create(entries[j].origin);
    case "fillPass":
    case "deletePass":
      await request(a, { ...targetSite(), id: entries[j].id });
      if (a === "deletePass") return vault();
      hide();
      toast("Форма заполнена");
      return;
    case "sync":
      return syncNow();
  }
  settingsInfo = await request(
    ["cloud", "extensions", "updatesPanel"].includes(a) ? "info" : a,
    j,
  );
  if (["extensions", "switchExt", "removeExt", "extension"].includes(a))
    extensions();
  else if (["cloud", "folder", "stopSync"].includes(a)) {
    cloud();
    if (a === "folder") await syncNow();
  } else {
    updatePanel();
    updateNotice();
  }
}
function featureAction(command) {
  const [a, j] = command.split(":");
  if (
    !"offerSetting contact saveContact clearContact scene profile signin prefer forget service vault generate revealPassword savePass openPass fillPass deletePass sync cloud folder stopSync extensions webStore repeek installStore darkSite popupExt switchExt removeExt extension updatesPanel updates stopUpdates check githubLogin githubUpdates later installUpdate restartUpdate"
      .split(" ")
      .includes(a)
  )
    return false;
  feature(a, Number(j)).catch((e) => toast(e.message));
  return true;
}
request("info").then((info) => {
  settingsInfo = info;
  updateStoreAction();
  updateNotice();
  syncNow();
});
setInterval(syncNow, 30000);

let syncTimer;
window.addEventListener("alliance-save", () => {
  if (settingsInfo.folder && !busy) {
    clearTimeout(syncTimer);
    syncTimer = setTimeout(syncNow, 1200);
  }
});

async function contactEditor() {
  const profile = await request("contact");
  const fields = {
    "given-name": "Имя",
    "family-name": "Фамилия",
    email: "Электронная почта",
    tel: "Телефон",
    "address-line1": "Улица, дом, квартира",
    "address-level2": "Город",
    "postal-code": "Почтовый индекс",
  };
  show(
    "contact",
    "Автозаполнение",
    "<p>Данные шифруются на этом компьютере. Выберите подсказку на HTTPS-сайте для заполнения пустых полей формы.</p>" +
      Object.entries(fields)
        .map(
          ([key, title]) =>
            '<label class="contact">' +
            title +
            '<input autocomplete="off" maxlength="180" data-contact="' +
            key +
            '" value="' +
            esc(profile[key] || "") +
            '"></label>',
        )
        .join("") +
      '<button data-a="saveContact" class="primary">Сохранить</button>' +
      button("clearContact", "trash-2", "Удалить данные"),
  );
}
const offerBox = $("#suggest");
offerBox.onmousedown = (e) => e.preventDefault();
offerBox.onclick = (e) => e.stopPropagation();
function addChoice(symbol, title, subtitle, action) {
  const option = document.createElement("button");
  option.setAttribute("role", "option");
  option.innerHTML =
    icon(symbol) +
    "<span>" +
    esc(title) +
    (subtitle ? "<small>" + esc(subtitle) + "</small>" : "") +
    "</span>";
  option.onclick = () => {
    closeOffers();
    action();
  };
  offerBox.append(option);
}
function placeOffers(left, top, width) {
  Object.assign(offerBox.style, {
    left: left + "px",
    top: top + "px",
    width: width + "px",
    maxHeight: Math.max(70, innerHeight - top - 12) + "px",
  });
  offerBox.hidden = false;
  offerBox.scrollTop = 0;
}
async function offerFields(kind) {
  closeOffers();
  const site = targetSite(),
    stamp = offerVersion;
  if (current.offer || !site || !kind || !state.autofill || menu || editor.open)
    return;
  try {
    const items = await request("matches", { ...site, kind });
    if (
      stamp !== offerVersion ||
      targetSite()?.tab !== site.tab ||
      !items ||
      (Array.isArray(items) && !items.length)
    )
      return;
    offerBox.innerHTML = "<p>Автозаполнение · " + esc(site.origin) + "</p>";
    const apply = async (a, id) => {
      if (
        targetSite()?.tab !== site.tab ||
        targetSite()?.origin !== site.origin
      )
        return;
      try {
        await request(a, { ...site, focused: true, id });
        toast("Форма заполнена");
      } catch (e) {
        toast(e.message);
      }
    };
    if (kind === "login")
      for (const item of items)
        addChoice("key-round", item.user, "Заполнить логин и пароль", () =>
          apply("fillPass", item.id),
        );
    else
      addChoice(
        "user-round",
        "Заполнить контактные данные",
        "Только пустые поля",
        () => apply("fillContact"),
      );
    placeOffers(innerWidth - 364, 96, 350);
  } catch {}
}
const choicePool = [];
let indexRevision = -1,
  indexLinks,
  indexHistory,
  indexMarks,
  searchEntries = [];
function addressOffers(el) {
  const query = el.value.trim().toLowerCase();
  if (!state.suggestions || !query || el !== document.activeElement)
    return closeOffers();
  if (
    indexRevision !== searchRevision ||
    indexLinks !== state.links ||
    indexHistory !== state.history ||
    indexMarks !== state.marks
  ) {
    searchEntries = [];
    function add(title, href, symbol) {
      searchEntries.push({
        title,
        href,
        symbol,
        name: title.toLowerCase(),
        address: href.toLowerCase().replace(/^https?:\/\/(www\.)?/, ""),
      });
    }
    for (const [title, href] of state.links) add(title, href, "globe");
    for (const m of state.marks) add(m.title, m.url, "star");
    for (const m of state.history) add(m.title, m.url, "history");
    indexRevision = searchRevision;
    indexLinks = state.links;
    indexHistory = state.history;
    indexMarks = state.marks;
  }
  const buckets = [[], [], []],
    seen = new Set();
  for (const x of searchEntries) {
    const rank = x.address.startsWith(query)
      ? 0
      : x.name.startsWith(query)
        ? 1
        : x.name.includes(query) || x.address.includes(query)
          ? 2
          : -1;
    if (rank < 0 || seen.has(x.href)) continue;
    seen.add(x.href);
    if (buckets[rank].length < 6) buckets[rank].push(x);
    if (buckets[0].length === 6) break;
  }
  if (!seen.size) return closeOffers();
  const first = offerInput !== el;
  const rect = first ? el.form.getBoundingClientRect() : null;
  if (first) closeOffers();
  offerInput = el;
  if (selectedOffer >= 0)
    offerBox.children[selectedOffer]?.classList.remove("highlight");
  selectedOffer = -1;
  const matches = buckets.flat().slice(0, 6);
  for (const [i, x] of matches.entries()) {
    let node = choicePool[i];
    if (!node) {
      node = choicePool[i] = document.createElement("button");
      node.setAttribute("role", "option");
      node.onclick = () => {
        const field = offerInput;
        closeOffers();
        field.value = "";
        navigate(node.hrefValue);
      };
    }
    if (node.match !== x) {
      node.match = x;
      node.hrefValue = x.href;
      node.innerHTML =
        icon(x.symbol) +
        "<span>" +
        esc(x.title) +
        "<small>" +
        esc(x.href) +
        "</small></span>";
    }
    if (!node.isConnected) offerBox.append(node);
  }
  while (offerBox.childElementCount > matches.length)
    offerBox.lastChild.remove();
  if (first) placeOffers(rect.left, rect.bottom + 6, rect.width);
  else offerBox.scrollTop = 0;
}
for (const field of [url, $("#q")]) {
  field.addEventListener("input", () => addressOffers(field));
  field.addEventListener("blur", () => {
    if (offerInput === field) closeOffers();
  });
  field.addEventListener("keydown", (e) => {
    if (offerInput !== field || offerBox.hidden || e.isComposing) return;
    const options = offerBox.children;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      selectedOffer =
        selectedOffer < 0
          ? e.key === "ArrowDown"
            ? 0
            : options.length - 1
          : (selectedOffer +
              (e.key === "ArrowDown" ? 1 : -1) +
              options.length) %
            options.length;
      for (const [j, el] of Array.from(options).entries())
        el.classList.toggle("highlight", j === selectedOffer);
      options[selectedOffer].scrollIntoView({ block: "nearest" });
    } else if (e.key === "Enter" && selectedOffer >= 0) {
      e.preventDefault();
      options[selectedOffer].click();
    } else if (e.key === "Tab" && !e.shiftKey) {
      e.preventDefault();
      field.value = options[Math.max(0, selectedOffer)].hrefValue;
      closeOffers();
    } else if (e.key === "Escape") {
      e.preventDefault();
      closeOffers();
    }
  });
}
window.addEventListener("resize", closeOffers);
