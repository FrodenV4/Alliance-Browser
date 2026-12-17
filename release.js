const fs = require("node:fs"),
  path = require("node:path"),
  crypto = require("node:crypto");
const key = path.join(
  process.env.LOCALAPPDATA,
  "AlliancePublisher",
  "release.pem",
);
if (!fs.existsSync(key)) {
  if (fs.existsSync("publisher.pem"))
    throw Error("Отсутствует исходный ключ издателя");
  fs.mkdirSync(path.dirname(key), { recursive: true });
  fs.writeFileSync(
    key,
    crypto
      .generateKeyPairSync("ed25519")
      .privateKey.export({ format: "pem", type: "pkcs8" }),
    { flag: "wx", mode: 0o600 },
  );
}
const secret = fs.readFileSync(key);
const pub = crypto
  .createPublicKey(secret)
  .export({ format: "pem", type: "spki" });
if (!fs.existsSync("publisher.pem")) fs.writeFileSync("publisher.pem", pub);
if (fs.readFileSync("publisher.pem", "utf8").trim() !== pub.trim())
  throw Error("Ключ издателя не совпадает");
if (require.main === module) {
  const files = Object.fromEntries(
    require("./bundle.json").map((f) => [f, fs.readFileSync(f, "utf8")]),
  );
  const payload = JSON.stringify({
    version: require("./package.json").version,
    format: 1,
    files,
  });
  fs.mkdirSync("dist/updates", { recursive: true });
  fs.writeFileSync(
    "dist/updates/alliance.json",
    JSON.stringify({
      payload,
      signature: crypto
        .sign(null, Buffer.from(payload), secret)
        .toString("base64"),
    }),
  );
}
