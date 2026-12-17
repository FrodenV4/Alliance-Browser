const fs = require("node:fs/promises"),
  path = require("node:path");
function validURL(s) {
  if (typeof s !== "string" || s.length > 8192) return false;
  try {
    let u = new URL(s);
    return (
      ["http:", "https:"].includes(u.protocol) && !u.username && !u.password
    );
  } catch {
    return false;
  }
}
function clean(p) {
  const q = {};
  for (const k of ["motion", "clock", "quick", "compact", "brand"])
    if (typeof p[k] === "boolean") q[k] = p[k];
  if (["Google", "DuckDuckGo", "Bing"].includes(p.engine)) q.engine = p.engine;
  if (/^#[a-f0-9]{6}$/i.test(p.accent) || p.accent === "")
    q.accent = String(p.accent);
  for (const [k, max] of [
    ["theme", 5],
    ["scene", 3],
    ["speed", 2],
    ["shade", 60],
  ])
    if (Number.isInteger(p[k]) && p[k] >= 0 && p[k] <= max) q[k] = p[k];
  if (Array.isArray(p.links))
    q.links = p.links
      .filter(
        (a) =>
          Array.isArray(a) &&
          typeof a[0] === "string" &&
          a[0].trim() &&
          validURL(a[1]),
      )
      .map(([name, url, i]) => [
        name.slice(0, 30),
        url,
        ["Youtube", "Telegram", "Github", "Discord", "Spotify"].includes(i)
          ? i
          : null,
      ]);
  return q;
}
// Per-device snapshots, per-setting timestamps and bookmark deletion markers.
module.exports = async function (folder, id, local, first) {
  const directory = path.join(folder, "Alliance-sync");
  await fs.mkdir(directory, { recursive: true });
  const own = id + ".json",
    files = (await fs.readdir(directory))
      .filter((f) => /^[a-f0-9-]{36}\.json$/.test(f))
      .sort();
  const records = new Map();
  let past = null;
  for (const file of files) {
    const full = path.join(directory, file);
    if ((await fs.stat(full)).size > 8e6)
      throw Error("Слишком большой файл синхронизации");
    const data = JSON.parse(await fs.readFile(full, "utf8"));
    if (file === own) past = data;
    for (const [k, v] of Object.entries(data)) {
      if (
        !Array.isArray(v) ||
        !Number.isSafeInteger(v[0]) ||
        v[0] > Date.now() + 300000
      )
        continue;
      if (!records.has(k) || records.get(k)[0] < v[0]) records.set(k, v);
    }
  }
  const prefs = clean(local),
    now = Date.now();
  function set(key, value) {
    if (
      !records.has(key) ||
      (!first &&
        past &&
        JSON.stringify(past[key]?.[1]) !== JSON.stringify(value))
    )
      records.set(key, [now, value]);
  }
  for (const [k, v] of Object.entries(prefs)) set(k, v);
  const urls = new Set();
  for (const m of local.marks) {
    const key = "url:" + m.url;
    urls.add(key);
    set(key, m.title);
  }
  if (!first && past)
    for (const k of Object.keys(past))
      if (k.startsWith("url:") && past[k][1] !== null && !urls.has(k))
        set(k, null);
  const result = Object.create(null),
    marks = [];
  for (const [k, [, v]] of records) {
    if (k.startsWith("url:")) {
      if (validURL(k.slice(4)) && typeof v === "string")
        marks.push({ url: k.slice(4), title: v.slice(0, 250) });
    } else result[k] = v;
  }
  const output = JSON.stringify(Object.fromEntries(records));
  if (output !== JSON.stringify(past)) {
    const file = path.join(directory, own);
    await fs.writeFile(file + ".tmp", output);
    await fs.rename(file + ".tmp", file);
  }
  return { ...clean(result), marks };
};
