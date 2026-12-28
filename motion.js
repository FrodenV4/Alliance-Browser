let sceneShown = -1;
function paint(p, accent) {
  const color = p.accent || accent;
  document.body.style.setProperty("--accent", color);
  const rgb = color
    .slice(1)
    .match(/../g)
    .map((x) => parseInt(x, 16));
  document.body.style.setProperty(
    "--ink",
    rgb[0] * 0.299 + rgb[1] * 0.587 + rgb[2] * 0.114 > 145 ? "#18172c" : "#fff",
  );
  document.body.classList.toggle("compact", p.compact);
  $("h1").hidden = !p.brand;
  const home = $("#home");
  home.style.setProperty("--dim", p.shade / 100);
  home.style.setProperty("--pace", [1.8, 1, 0.55][p.speed]);
  act("profile").classList.toggle("preferred", !!p.google);
  act("profile").title = p.google || "Профиль Google";
  if (sceneShown === p.scene) return;
  sceneShown = p.scene;
  showLandscape(p.scene);
  home.dataset.scene = p.scene;
  const weather = $("#weather");
  weather.replaceChildren();
  const n = [40, 3, 92, 42][p.scene];
  for (let i = 0; i < n; i++) {
    const el = document.createElement("b");
    el.style.cssText =
      "--x:" +
      Math.random() * 100 +
      "%;--y:" +
      Math.random() * 54 +
      "%;--size:" +
      (1 + Math.random() * 3) +
      "px;--time:" +
      (4 + Math.random() * 10) +
      "s;--delay:-" +
      Math.random() * 17 +
      "s;--i:" +
      i;
    weather.append(el);
  }
}
function sceneOptions() {
  return (
    '<div class="row line">Акцент<input id="accent" aria-label="Цвет акцента" type="color" value="' +
    (state.accent || themes[state.theme][1]) +
    '"></div><p>Живой фон</p><div class="scenes">' +
    ["Звёзды", "Сияние", "Снег", "Закат"]
      .map(
        (name, j) =>
          '<button class="scene s' +
          j +
          (state.scene === j ? " chosen" : "") +
          '" data-a="scene:' +
          j +
          '">' +
          icon(["sparkles", "wind", "snowflake", "sun"][j]) +
          name +
          "</button>",
      )
      .join("") +
    '</div><label class="row line">Затемнение<input type="range" id="shade" min="0" max="60" value="' +
    state.shade +
    '"></label><label class="row line">Скорость<input type="range" id="speed" min="0" max="2" value="' +
    state.speed +
    '"></label><hr>'
  );
}
const faviconCache = new Map();
function staticBrand(host) {
  if (host === "faceit.com" || host.endsWith(".faceit.com")) return "Faceit";
  return {
    "www.youtube.com": "Youtube",
    "youtube.com": "Youtube",
    "github.com": "Github",
    "web.telegram.org": "Telegram",
    "discord.com": "Discord",
    "open.spotify.com": "Spotify",
    "www.google.com": "Google",
  }[host];
}
function fetchFavicon(src) {
  if (faviconCache.has(src)) return faviconCache.get(src);
  const task = (async () => {
    try {
      const data =
        /^data:image\/(png|jpeg|webp|gif|svg\+xml|x-icon);/i.test(src) &&
        src.length < 700000
          ? src
          : (await desktop.request("favicon", src)).value;
      if (!data) return "";
      const img = new Image();
      img.src = data;
      await img.decode();
      if (
        data.length > 32768 ||
        img.naturalWidth > 128 ||
        img.naturalHeight > 128
      ) {
        const c = document.createElement("canvas");
        c.width = c.height = 64;
        c.getContext("2d", { willReadFrequently: true }).drawImage(
          img,
          0,
          0,
          64,
          64,
        );
        return c.toDataURL();
      }
      return data;
    } catch {
      return "";
    }
  })();
  // Large inline icon URLs otherwise remain live as keys after tabs close.
  if (src.length > 8192) return task;
  faviconCache.set(src, task);
  if (faviconCache.size > 64)
    faviconCache.delete(faviconCache.keys().next().value);
  task.then((data) => {
    if (!data && faviconCache.get(src) === task) faviconCache.delete(src);
  });
  return task;
}
const siteIcons = new Map();
let iconSave;
const savedIcons = new Map(JSON.parse(localStorage.linkIcons || "[]"));
function rememberIcon(origin, img) {
  if (!state.links.some(([, url]) => new URL(url).origin === origin)) return;
  try {
    const c = document.createElement("canvas");
    c.width = c.height = 64;
    c.getContext("2d").drawImage(img, 0, 0, 64, 64);
    savedIcons.set(origin, c.toDataURL());
    while (savedIcons.size > 80)
      savedIcons.delete(savedIcons.keys().next().value);
    clearTimeout(iconSave);
    iconSave = setTimeout(() => {
      try {
        localStorage.linkIcons = JSON.stringify([...savedIcons]);
      } catch {}
    }, 300);
  } catch {}
}
async function paintIcon(el, href, sources = [], brand) {
  const u = new URL(href),
    known = brand || staticBrand(u.hostname);
  const token = Symbol();
  el.iconToken = token;
  if (known) {
    el.innerHTML = icon(known);
    return;
  }
  const root = u.origin + "/favicon.ico";
  if (savedIcons.has(u.origin)) {
    const cached = new Image();
    cached.alt = "";
    cached.src = savedIcons.get(u.origin);
    el.replaceChildren(cached);
    if (!sources.length) return;
  }
  const candidates = new Set([...sources, siteIcons.get(u.origin), root]);
  for (const src of candidates) {
    if (!src || !/^(https?:|data:image)/i.test(src)) continue;
    const data = await fetchFavicon(src);
    if (el.iconToken !== token || !el.isConnected) return;
    if (!data) continue;
    const img = new Image();
    img.src = data;
    img.alt = "";
    el.replaceChildren(img);
    if (!savedIcons.has(u.origin) || src !== root) {
      await img.decode().catch(() => {});
      if (el.iconToken !== token) return;
      rememberIcon(u.origin, img);
    }
    if (src !== root && siteIcons.get(u.origin) !== src) {
      siteIcons.set(u.origin, src.length > 8192 ? data : src);
      if (siteIcons.size > 100) siteIcons.delete(siteIcons.keys().next().value);
      for (const tile of document.querySelectorAll(".tile[data-origin]")) {
        if (tile.dataset.origin === u.origin) {
          tile.iconToken = null;
          tile.replaceChildren(img.cloneNode());
        }
      }
    }
    return;
  }
}
let activeNode;
function updateStrip(changed) {
  const strip = $("#tabs");
  if (activeNode !== current?.node) {
    activeNode?.classList.remove("active");
    activeNode = null;
  }
  if (
    changed?.node &&
    strip.children.length === tabs.length &&
    changed.node.parentNode === strip
  ) {
    updateTab(changed);
    if (current?.node !== activeNode && changed !== current) updateTab(current);
    return;
  }
  const live = new Set(tabs.map((t) => t.node));
  if (drag && (!tabs.includes(drag.t) || tabs.length !== drag.count))
    endDrag(false);
  for (const node of [...strip.children]) if (!live.has(node)) node.remove();
  tabs.forEach((t, j) => {
    if (!t.node) {
      t.node = document.createElement("div");
      t.node.className = "tab";
      t.node.innerHTML = "<i></i><span></span>" + button("closeTab:" + j, "x");
      t.node.querySelector("button").title = "Закрыть вкладку";
    }
    const node = t.node;
    if (strip.children[j] !== node)
      strip.insertBefore(node, strip.children[j] || null);
    if (node.dataset.a !== "tab:" + j) {
      node.dataset.a = "tab:" + j;
      node.lastElementChild.dataset.a = "closeTab:" + j;
    }
    updateTab(t);
  });
}
function updateTab(t) {
  const node = t.node;
  if (t === current) activeNode = node;
  if (node.title !== t.title) {
    node.title = t.title;
    node.querySelector("span").textContent = t.title;
  }
  node.classList.toggle("active", t === current);
  node.classList.toggle("loading", !!t.loading);
  node.classList.toggle("asleep", !!t.asleep);
  let sound = node.querySelector(".tabSound");
  if (t.muted || (t.playing && t.url)) {
    if (!sound) {
      sound = document.createElement("button");
      sound.className = "tabSound";
      node.lastElementChild.before(sound);
    }
    sound.dataset.a = "muteTab:" + node.dataset.a.split(":")[1];
    const label = t.muted ? "Включить звук" : "Отключить звук";
    if (sound.title !== label) {
      sound.title = label;
      sound.setAttribute("aria-label", label);
      sound.innerHTML = icon(t.muted ? "volume-x" : "volume-2");
    }
  } else sound?.remove();
  const symbol = t.url ? "globe" : "crown";
  const key = t.url
    ? new URL(t.url).origin + "|" + (t.view ? t.iconRevision || 0 : "pending")
    : "home";
  if (node.dataset.icon !== key) {
    node.dataset.icon = key;
    node.firstChild.iconToken = null;
    node.firstChild.innerHTML = icon(symbol);
    if (t.url && t.view) paintIcon(node.firstChild, t.url, t.favicons);
    else if (t.url) {
      const host = new URL(t.url);
      const brand = staticBrand(host.hostname);
      if (brand) node.firstChild.innerHTML = icon(brand);
      else if (savedIcons.has(host.origin)) paintIcon(node.firstChild, t.url);
    }
  }
}
function endDrag(commit) {
  const d = drag;
  if (!d) return;
  drag = null;
  cancelAnimationFrame(d.frame);
  const strip = $("#tabs");
  if (strip.hasPointerCapture(d.id)) strip.releasePointerCapture(d.id);
  const rects =
    d.moving && commit
      ? tabs.map((t) => [t.node, t.node.getBoundingClientRect().left])
      : [];
  if (!d.moving) return;
  for (const el of strip.children) {
    el.style.transition = "none";
    el.style.transform = "";
    el.classList.remove("lift");
  }
  if (commit) {
    tabs.splice(d.from, 1);
    tabs.splice(d.to, 0, d.t);
    updateStrip();
    scheduleSession();
    if (state.motion)
      for (const [el, left] of rects) {
        const dx = left - el.getBoundingClientRect().left;
        if (dx)
          el.animate(
            [{ transform: "translateX(" + dx + "px)" }, { transform: "none" }],
            { duration: 165, easing: "ease-out" },
          );
      }
  }
  void strip.offsetWidth;
  for (const el of strip.children) el.style.transition = "";
}
function moveStrip() {
  const d = drag,
    strip = $("#tabs");
  if (!d || !d.moving) return;
  const bounds = strip.getBoundingClientRect();
  const scroll = d.x < bounds.left + 24 ? -9 : d.x > bounds.right - 24 ? 9 : 0;
  const prevScroll = strip.scrollLeft;
  if (scroll) strip.scrollLeft += scroll;
  const dx = Math.max(
    -d.from * d.width,
    Math.min(
      (tabs.length - 1 - d.from) * d.width,
      d.x - d.start + strip.scrollLeft - d.scroll,
    ),
  );
  const next = d.from + Math.round(dx / d.width);
  d.t.node.style.transform = "translate3d(" + dx + "px,0,0)";
  if (next !== d.to) {
    for (let i = Math.min(d.to, next); i <= Math.max(d.to, next); i++) {
      if (i === d.from) continue;
      const delta =
        i > d.from && i <= next
          ? -d.width
          : i < d.from && i >= next
            ? d.width
            : 0;
      tabs[i].node.style.transform = "translate3d(" + delta + "px,0,0)";
    }
    d.to = next;
  }
  d.frame =
    prevScroll !== strip.scrollLeft ? requestAnimationFrame(moveStrip) : null;
}
document.addEventListener("DOMContentLoaded", () => {
  const strip = $("#tabs");
  strip.onpointerdown = (e) => {
    const node = e.target.closest(".tab");
    if (!node || e.button || e.target.closest("button")) return;
    const from = tabs.findIndex((t) => t.node === node);
    drag = {
      from,
      to: from,
      t: tabs[from],
      id: e.pointerId,
      start: e.clientX,
      scroll: strip.scrollLeft,
      width: node.getBoundingClientRect().width + 3,
      count: tabs.length,
    };
  };
  window.addEventListener("pointermove", (e) => {
    if (!drag || drag.id !== e.pointerId) return;
    drag.x = e.clientX;
    if (!drag.moving && Math.abs(drag.x - drag.start) > 5) {
      strip.setPointerCapture(drag.id);
      drag.moving = true;
      drag.t.node.classList.add("lift");
    }
    if (drag.moving && !drag.frame)
      drag.frame = requestAnimationFrame(moveStrip);
  });
  window.addEventListener("pointerup", (e) => {
    if (drag?.moving) {
      drag.x = e.clientX;
      cancelAnimationFrame(drag.frame);
      moveStrip();
    }
    endDrag(true);
  });
  window.addEventListener("pointercancel", () => endDrag(false));
  window.addEventListener("blur", () => endDrag(false));
  panel.addEventListener("input", (e) => {
    const k = e.target.id;
    if (["accent", "speed", "shade"].includes(k)) {
      state[k] = k === "accent" ? e.target.value : +e.target.value;
      paint(state, themes[state.theme][1]);
      save();
    }
  });
});

// Keep the same buttons and decoded icons when the order or theme changes.
const quickNodes = new WeakMap();
const iconLoader = new IntersectionObserver(
  (items) => {
    for (const { target, isIntersecting } of items) {
      if (!isIntersecting || !target.isConnected) continue;
      iconLoader.unobserve(target);
      const [, href, brand] = target.link;
      paintIcon(target, href, [], brand);
    }
  },
  { root: document.querySelector("#links"), rootMargin: "110px 0px" },
);
let quickDrag = null;
function drawLinks() {
  const grid = $("#links");
  if (!grid.lastElementChild) {
    grid.innerHTML =
      '<button data-a="add"><span class="tile">' +
      icon("plus") +
      "</span><label>Добавить</label></button>";
  }
  const add = grid.lastElementChild;
  const live = new Set(state.links);
  for (const node of [...grid.children]) {
    if (node !== add && !live.has(node.link)) {
      iconLoader.unobserve(node.firstChild);
      node.remove();
    }
  }
  state.links.forEach((link, j) => {
    let node = quickNodes.get(link);
    if (!node) {
      const [title, href, i] = link;
      node = document.createElement("button");
      node.link = link;
      node.title =
        title + " · Перетащите для перемещения · Правая кнопка — изменить";
      node.innerHTML =
        '<span class="tile ' +
        (i || "") +
        '">' +
        icon(i || "globe") +
        "</span><label>" +
        esc(title) +
        "</label>";
      const tile = node.firstChild;
      tile.dataset.origin = new URL(href).origin;
      tile.link = link;
      quickNodes.set(link, node);
      iconLoader.observe(tile);
    }
    if (grid.children[j] !== node)
      grid.insertBefore(node, grid.children[j] || add);
    if (node.dataset.a !== "link:" + j) node.dataset.a = "link:" + j;
  });
}
function installLinkDrag() {
  const grid = $("#links");
  let suppress = false;
  grid.ondragstart = (e) => e.preventDefault();
  grid.addEventListener(
    "click",
    (e) => {
      if (suppress) {
        e.preventDefault();
        e.stopPropagation();
        suppress = false;
      }
    },
    true,
  );
  grid.onpointerdown = (e) => {
    suppress = false;
    const node = e.target.closest("button");
    if (!node?.link || e.button !== 0 || !e.isPrimary) return;
    quickDrag = {
      node,
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      startX: e.clientX,
      startY: e.clientY,
      from: state.links.indexOf(node.link),
    };
  };
  function start(d) {
    grid.setPointerCapture(d.id);
    d.items = state.links.map((link) => quickNodes.get(link));
    d.slots = d.items.map((el) => el.getBoundingClientRect());
    d.columns = d.slots.findIndex((r) => Math.abs(r.top - d.slots[0].top) > 1);
    if (d.columns < 1) d.columns = d.slots.length;
    d.rowStep = d.slots[d.columns]?.top - d.slots[0].top || 1;
    d.bounds = grid.getBoundingClientRect();
    d.scroll = grid.scrollTop;
    d.to = d.from;
    d.moved = new Set();
    grid.classList.add("sorting");
    d.node.classList.add("picked");
  }
  function move() {
    const d = quickDrag;
    if (!d?.slots) return;
    d.frame = 0;
    const edge =
      d.y < d.bounds.top + 25 ? -9 : d.y > d.bounds.bottom - 25 ? 9 : 0;
    const previous = grid.scrollTop;
    if (edge) grid.scrollTop += edge;
    const offset = grid.scrollTop - d.scroll,
      dx = d.x - d.startX,
      dy = d.y - d.startY + offset;
    d.node.style.transform = "translate3d(" + dx + "px," + dy + "px,0)";
    const slot = d.slots[d.from],
      cx = slot.x + dx + slot.width / 2,
      cy = slot.y + dy + slot.height / 2;
    let nearest = d.to,
      min = Infinity;
    // Find the closest slot within one row even for a large collection.
    const row = Math.max(
      0,
      Math.min(
        Math.floor((d.slots.length - 1) / d.columns),
        Math.round((cy - slot.height / 2 - d.slots[0].top) / d.rowStep),
      ),
    );
    for (
      let i = row * d.columns;
      i < Math.min(d.slots.length, (row + 1) * d.columns);
      i++
    ) {
      const r = d.slots[i],
        distance =
          (r.x + r.width / 2 - cx) ** 2 + (r.y + r.height / 2 - cy) ** 2;
      if (distance < min) {
        min = distance;
        nearest = i;
      }
    }
    if (nearest !== d.to) {
      for (let i = Math.min(nearest, d.to); i <= Math.max(nearest, d.to); i++) {
        if (i === d.from) continue;
        const index =
          i > d.from && i <= nearest
            ? i - 1
            : i < d.from && i >= nearest
              ? i + 1
              : i;
        const a = d.slots[i],
          b = d.slots[index];
        d.items[i].style.transform =
          "translate3d(" + (b.x - a.x) + "px," + (b.y - a.y) + "px,0)";
        d.moved.add(d.items[i]);
      }
      d.to = nearest;
    }
    if (previous !== grid.scrollTop) d.frame = requestAnimationFrame(move);
  }
  function finish(commit) {
    const d = quickDrag;
    quickDrag = null;
    if (!d?.slots) return;
    cancelAnimationFrame(d.frame);
    suppress = true;
    setTimeout(() => (suppress = false), 0);
    if (grid.hasPointerCapture(d.id)) grid.releasePointerCapture(d.id);
    d.moved.add(d.node);
    const old = Array.from(d.moved, (el) => [el, el.getBoundingClientRect()]);
    grid.classList.remove("sorting");
    d.node.classList.remove("picked");
    for (const [el] of old) el.style.transform = "";
    if (commit && d.from !== d.to) {
      const [link] = state.links.splice(d.from, 1);
      state.links.splice(d.to, 0, link);
      grid.insertBefore(
        d.node,
        d.from < d.to ? d.items[d.to].nextSibling : d.items[d.to],
      );
      for (let j = Math.min(d.from, d.to); j <= Math.max(d.from, d.to); j++)
        grid.children[j].dataset.a = "link:" + j;
      save();
    }
    if (state.motion)
      for (const [el, rect] of old) {
        if (rect.bottom < d.bounds.top || rect.top > d.bounds.bottom) continue;
        const end = el.getBoundingClientRect();
        el.animate(
          [
            {
              transform:
                "translate(" +
                (rect.x - end.x) +
                "px," +
                (rect.y - end.y) +
                "px)",
            },
            { transform: "none" },
          ],
          { duration: 180, easing: "cubic-bezier(.2,.8,.2,1)" },
        );
      }
  }
  window.addEventListener("pointermove", (e) => {
    const d = quickDrag;
    if (!d || d.id !== e.pointerId) return;
    d.x = e.clientX;
    d.y = e.clientY;
    if (!d.slots && Math.hypot(d.x - d.startX, d.y - d.startY) > 5) start(d);
    if (d.slots && !d.frame) d.frame = requestAnimationFrame(move);
  });
  window.addEventListener("pointerup", (e) => {
    const d = quickDrag;
    if (!d || e.pointerId !== d.id) return;
    if (d.slots) {
      d.x = e.clientX;
      d.y = e.clientY;
      cancelAnimationFrame(d.frame);
      move();
    }
    finish(true);
  });
  for (const event of ["pointercancel", "blur", "resize"])
    window.addEventListener(event, () => finish(false));
  grid.onwheel = () => {
    if (quickDrag?.slots && !quickDrag.frame)
      quickDrag.frame = requestAnimationFrame(move);
  };
  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape") finish(false);
  });
}
document.addEventListener("DOMContentLoaded", installLinkDrag);

let offerVersion = 0,
  selectedOffer = -1,
  offerInput = null;
function closeOffers() {
  offerVersion++;
  selectedOffer = -1;
  offerInput = null;
  const box = document.getElementById("suggest");
  if (!box.hidden) {
    box.hidden = true;
    box.replaceChildren();
  }
}
