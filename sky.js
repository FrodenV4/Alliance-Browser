// Deterministic landscape. Each successive ridge adds finer terrain and nearer trees.
function drawSky(
  scene = 0,
  c = document.querySelector("canvas"),
  width = 2000,
  height = 1200,
) {
  // The landscape is drawn once. Keep the path-heavy raster work off the GPU.
  const g = c.getContext("2d", { alpha: false, willReadFrequently: true });
  const w = 2000,
    h = 1200;
  if (c.width !== width) c.width = width;
  if (c.height !== height) c.height = height;
  g.setTransform(width / w, 0, 0, height / h, 0, 0);
  let seed = [870, 249, 117, 612][scene];
  function r() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  function grad(y, end, ...colors) {
    let v = g.createLinearGradient(0, y, 0, end);
    colors.forEach((s, i) => v.addColorStop(i / (colors.length - 1), s));
    return v;
  }
  function glow(x, y, r, color) {
    let a = g.createRadialGradient(x, y, 0, x, y, r);
    a.addColorStop(0, color);
    a.addColorStop(1, "transparent");
    g.fillStyle = a;
    g.fillRect(x - r, y - r, r * 2, r * 2);
  }
  const palettes = [
    ["#0d112e", "#282656", "#574388", "#ac76ac", "#ffb997"],
    ["#051326", "#102544", "#22516a", "#669eab", "#bdbcd6"],
    ["#0a1027", "#182446", "#415777", "#8394b6", "#e0dcef"],
    ["#211532", "#583055", "#a74964", "#ec8268", "#ffc980"],
  ];
  g.fillStyle = grad(0, 1000, ...palettes[scene]);
  g.fillRect(0, 0, w, h);
  if (scene === 0 || scene === 3) glow(1560, 865, 740, "#ff927883");
  for (let i = 0; i < 950; i++) {
    let x = r() * w,
      y = r() * 780,
      s = 0.3 + r() ** 5 * 1.6;
    g.fillStyle = "rgba(255,247,252," + r() * (1 - y / 900) + ")";
    g.beginPath();
    g.arc(x, y, s, 0, 7);
    g.fill();
    if (s > 1.78) {
      g.fillRect(x - 0.5, y - 5, 1, 10);
      g.fillRect(x - 4, y - 0.5, 8, 1);
    }
  }
  glow(1600, 525, 245, "#ffceb562");
  g.fillStyle = grad(464, 586, "#fff5e3", "#ffdbc9");
  g.beginPath();
  g.arc(1600, 525, [61, 43, 59, 103][scene], 0, 7);
  g.fill();
  for (let i = 0; i < 55; i++) {
    g.save();
    g.translate(r() * w, 500 + r() * 370);
    g.scale(1, 0.018 + r() * 0.045);
    glow(0, 0, 65 + r() * 340, "#ffd3cb29");
    g.restore();
  }
  function pine(x, y, s) {
    g.beginPath();
    g.moveTo(x, y - s);
    for (let side of [-1, 1]) {
      g.moveTo(x, y - s);
      for (let k = 1; k < 19; k++) {
        const b = (s * k) / 18,
          a = b * (0.09 + r() * 0.12) * side;
        g.lineTo(x + a, y - s + b);
        g.lineTo(x + a * 0.4, y - s + b * 0.93);
      }
      g.lineTo(x, y);
      g.closePath();
    }
    g.fill();
  }
  function ridge(points, top, bottom, noise, tree = 0) {
    let a = [];
    function split(x, y, X, Y) {
      if (X - x <= 1) {
        a[x] = y;
        return;
      }
      let m = (x + X) >> 1,
        b = (y + Y) / 2 + (r() - 0.5) * noise * (X - x) ** 0.73;
      split(x, y, m, b);
      split(m, b, X, Y);
    }
    points.slice(1).forEach((p, i) => split(...points[i], ...p));
    g.fillStyle = grad(Math.min(...a), Math.max(...a) + 100, top, bottom);
    g.beginPath();
    g.moveTo(0, h);
    a.forEach((y, x) => g.lineTo(x, y));
    g.lineTo(w, h);
    g.fill();
    if (tree)
      for (let x = 0; x < w; x += 1 + r() * tree * 0.08)
        pine(x, a[Math.floor(x)] + 6, 9 + tree * (0.12 + r() ** 3));
  }
  ridge(
    [
      [0, 565],
      [230, 690],
      [430, 623],
      [840, 813],
      [1100, 772],
      [1230, 805],
      [1480, 665],
      [1600, 695],
      [1780, 570],
      [2000, 620],
    ],
    "#85619c",
    "#ec9fba",
    1.9,
  );
  ridge(
    [
      [0, 656],
      [200, 540],
      [395, 677],
      [506, 652],
      [730, 790],
      [1050, 865],
      [1330, 821],
      [1710, 688],
      [2000, 475],
    ],
    "#514783",
    "#bc81b0",
    1.65,
  );
  ridge(
    [
      [0, 529],
      [180, 671],
      [360, 720],
      [690, 858],
      [1020, 925],
      [1420, 846],
      [1630, 766],
      [1770, 770],
      [2000, 656],
    ],
    "#373367",
    "#946da1",
    1.45,
    12,
  );
  ridge(
    [
      [0, 670],
      [296, 800],
      [492, 810],
      [930, 996],
      [1210, 956],
      [1500, 913],
      [1710, 835],
      [2000, 705],
    ],
    "#292957",
    "#6c518b",
    1.15,
    28,
  );
  ridge(
    [
      [0, 781],
      [430, 914],
      [850, 1040],
      [1230, 1000],
      [1690, 917],
      [2000, 801],
    ],
    "#191c41",
    "#403566",
    1.3,
    62,
  );
  ridge(
    [
      [0, 888],
      [360, 987],
      [740, 1120],
      [1080, 1132],
      [1590, 1050],
      [2000, 911],
    ],
    "#0e122c",
    "#171631",
    1,
    108,
  );
  g.fillStyle = "#0a0d20";
  for (let i = 0; i < 260; i++) {
    let x = r() * w,
      u = Math.abs(x - 1000) / 1000;
    pine(x, 1260 - u ** 3 * 165, 120 + r() * u ** 3 * 280);
  }
  g.fillStyle = grad(940, 1200, "#08091d00", "#07091acf");
  g.fillRect(0, 940, w, 260);
}

if (typeof document === "undefined") {
  self.onmessage = ({ data: { scene, width, height } }) => {
    const surface = new OffscreenCanvas(width, height);
    drawSky(scene, surface, width, height);
    const bitmap = surface.transferToImageBitmap();
    self.postMessage(bitmap, [bitmap]);
  };
} else {
  // Keep landscape generation off the UI thread. Superseded jobs are cancelled.
  let worker = null,
    releaseTimer,
    resizeTimer,
    requested = -1,
    painted = -1;
  window.showLandscape = function (scene) {
    requested = scene;
    worker?.terminate();
    worker = null;
    const canvas = document.querySelector("canvas");
    clearTimeout(releaseTimer);
    if (document.hidden || document.getElementById("home").hidden) {
      releaseTimer = setTimeout(() => {
        // Leave a small preview to cover the worker's first frame on return.
        if (painted < 0 || canvas.width <= 320) return;
        const preview = document.createElement("canvas");
        preview.width = 320;
        preview.height = 192;
        preview
          .getContext("2d", { alpha: false, willReadFrequently: true })
          .drawImage(canvas, 0, 0, 320, 192);
        canvas.width = 320;
        canvas.height = 192;
        canvas.getContext("2d").drawImage(preview, 0, 0);
      }, 1200);
      return;
    }
    const width = Math.min(
      2000,
      Math.ceil(canvas.clientWidth * devicePixelRatio),
    );
    const height = Math.min(
      1200,
      Math.ceil(canvas.clientHeight * devicePixelRatio),
    );
    if (
      !width ||
      !height ||
      (painted === scene && canvas.width === width && canvas.height === height)
    )
      return;
    const fallback = () => {
      worker?.terminate();
      worker = null;
      drawSky(scene, canvas, width, height);
      painted = scene;
    };
    try {
      const job = (worker = new Worker("sky.js"));
      job.onmessage = ({ data }) => {
        if (job !== worker) {
          data.close();
          return;
        }
        canvas.width = data.width;
        canvas.height = data.height;
        canvas
          .getContext("2d", { alpha: false, willReadFrequently: true })
          .drawImage(data, 0, 0);
        data.close();
        job.terminate();
        worker = null;
        painted = scene;
      };
      job.onerror = () => {
        if (job === worker) fallback();
      };
      job.postMessage({ scene, width, height });
    } catch {
      fallback();
    }
  };
  window.addEventListener("resize", () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      if (requested >= 0) showLandscape(requested);
    }, 180);
  });
  document.addEventListener("visibilitychange", () => {
    if (requested >= 0) showLandscape(requested);
  });
}
