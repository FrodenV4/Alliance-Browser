// Run against a packaged Alliance in a temporary profile. Measures renderer work,
// not GPU frame rate or time spent fetching remote websites.
const { _electron } = require("playwright-core"),
  fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os");
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "Alliance-bench-"));
const executablePath = path.resolve(
  process.env.ALLIANCE_OUT || "dist/Alliance",
  "Alliance.exe",
);
(async () => {
  let app;
  try {
    app = await _electron.launch({
      executablePath,
      env: { ...process.env, ALLIANCE_TEST_PROFILE: profile },
    });
    const page = await app.firstWindow();
    page.on("pageerror", console.error);
    const load = [];
    for (let i = 0; i < 6; i++) {
      if (i) await page.reload();
      await page.waitForSelector(".tab");
      load.push(
        await page.evaluate(
          () =>
            performance.getEntriesByType("navigation")[0]
              .domContentLoadedEventEnd,
        ),
      );
    }
    const stats = await page.evaluate(async () => {
      const results = {};
      const sample = (name, count, fn) => {
        const runs = [];
        for (let j = 0; j < 6; j++) {
          const start = performance.now();
          for (let i = 0; i < count; i++) fn(i);
          if (j) runs.push(+(performance.now() - start).toFixed(2));
        }
        results[name] = runs.sort((a, b) => a - b)[2];
      };
      state.motion = false;
      customize();
      for (let i = 0; i < 99; i++) tabs.push({ title: "Tab " + i, url: "" });
      drawTabs();
      sample("switch100", 100, (i) => select(tabs[i]));
      sample("refresh200", 200, (i) => {
        current.title = "Title " + i;
        render();
      });
      state.links = Array.from({ length: 170 }, (_, i) => [
        "Link " + i,
        "https://github.com/demo-" + i,
      ]);
      state.history = Array.from({ length: 500 }, (_, i) => ({
        url: "https://example.org/page-" + i,
        title: "Example " + i,
      }));
      drawLinks();
      sample("customize30", 30, (i) => {
        state.theme = i % 6;
        customize();
      });
      url.focus();
      sample("suggest60", 60, (i) => {
        url.value = ["e", "ex", "exam", "example", "example.org", "page"][
          i % 6
        ];
        addressOffers(url);
      });
      return results;
    });
    console.log({
      rendererLoadMedian: load.slice(1).sort((a, b) => a - b)[2],
      ...stats,
    });
  } finally {
    await app?.close();
    fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
  }
})();
