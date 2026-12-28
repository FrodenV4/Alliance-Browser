const fs = require("fs"),
  sharp = require("sharp"),
  brands = require("@fortawesome/free-brands-svg-icons");
const crown =
  '<svg viewBox="0 0 64 56" fill="currentColor"><path d="M7 39 2 10Q1 5 6 8L20 19 29 3Q32 -2 35 3L44 19 58 8Q63 5 62 10L57 39Q56 42 53 42H11Q8 42 7 39"/><rect x="9" y="47" width="46" height="6" rx="3"/></svg>';
const faceit = require("simple-icons").siFaceit;
const icons = {
  crown,
  Faceit:
    '<svg viewBox="0 0 24 24" fill="#' +
    faceit.hex +
    '"><path d="' +
    faceit.path +
    '"/></svg>',
};
for (const name of "volume-2 volume-x store video video-off mic mic-off cookie info circle puzzle user-round circle-user-round key-round cloud refresh-cw palette sparkles snowflake moon sun wind eye eye-off plus x minus square copy chevron-down chevron-right arrow-left arrow-right rotate-cw house star history download settings sliders-horizontal menu search globe ellipsis pencil check trash-2 external-link folder clock-3 shield-check lock-keyhole triangle-alert maximize panel-left mouse-pointer-2 image music-2".split(
  " ",
)) {
  icons[name] = fs
    .readFileSync("node_modules/lucide-static/icons/" + name + ".svg", "utf8")
    .split("-->")
    .pop()
    .trim();
}
for (const name of [
  "Youtube",
  "Github",
  "Discord",
  "Telegram",
  "Spotify",
  "Reddit",
  "WikipediaW",
  "Twitch",
]) {
  const [w, h, , , d] = brands["fa" + name].icon;
  icons[name] =
    '<svg viewBox="0 0 ' +
    w +
    " " +
    h +
    '" fill="currentColor"><path d="' +
    d +
    '"/></svg>';
}
icons.Google =
  '<svg viewBox="0 0 24 24"><path fill="#4285F4" d="M23.5 12.3q0-1.2-.2-2.3H12v4.5h6.5a5.6 5.6 0 0 1-2.4 3.7l3.9 3c2.2-2.1 3.5-5.1 3.5-8.9"/><path fill="#34A853" d="M12 24q4.8 0 8-2.8l-3.9-3a7.2 7.2 0 0 1-11-3.9l-4 3.1A12 12 0 0 0 12 24"/><path fill="#FBBC05" d="M5.1 14.3a7 7 0 0 1 0-4.6l-4-3.1a12 12 0 0 0 0 10.8z"/><path fill="#EA4335" d="M12 4.7q3 0 5.1 2l3.5-3.5A12 12 0 0 0 1.1 6.6l4 3.1A7.3 7.3 0 0 1 12 4.7"/></svg>';
fs.writeFileSync("icons.js", "const icons=" + JSON.stringify(icons));
const svg =
  '<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" rx="64" fill="#19172d"/>' +
  crown
    .replace("viewBox", 'x="31" y="43" width="194" height="170" viewBox')
    .replace("currentColor", "#bcabff") +
  "</svg>";
module.exports = Promise.all(
  [256, 64, 48, 32, 16].map((n) =>
    sharp(Buffer.from(svg)).resize(n).png().toBuffer(),
  ),
)
  .then(require("png-to-ico").default)
  .then((b) => fs.writeFileSync("app.ico", b));
fs.writeFileSync(
  "NOTICE.txt",
  ["lucide-static", "@fortawesome/free-brands-svg-icons"]
    .map((n) =>
      fs.readFileSync(
        "node_modules/" + n + "/LICENSE" + (n.startsWith("@") ? ".txt" : ""),
        "utf8",
      ),
    )
    .join("\n") +
    "\nFACEIT icon via Simple Icons (CC0). Source: " +
    faceit.source,
);
