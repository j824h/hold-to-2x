"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { chromium } = require("playwright");
const { buildPackage } = require("../scripts/package-release.cjs");

const origin = "https://www.tving.com";
const fixture = `<!doctype html><html><head><style>
  body { margin: 0; }
  .cjp-wrap { position: relative; width: 800px; height: 450px; }
  .cjp-wrap:fullscreen { width: 100vw; height: 100vh; }
  #test, video { width: 100%; height: 100%; }
  .cjp__ui-control-bg { position: absolute; inset: 0; }
  .controls { position: absolute; bottom: 8px; left: 8px; }
</style></head><body>
  <div class="cjp-wrap">
    <div id="test" data-testid="player-video-root"><video src="/clip.webm" muted loop></video></div>
    <div class="cjp__ui">
      <div class="cjp__ui-control cjp__ui-control-bg" tabindex="-1"></div>
      <div class="controls cjp__ui-top-con">
        <button class="con__togglePlay">Play/pause</button>
        <button id="fullscreen">Fullscreen</button>
        <input id="text" placeholder="Typing must remain unaffected">
      </div>
    </div>
  </div>
  <button id="outside">Outside player</button>
  <script>
    const video = document.querySelector("video");
    window.surfaceClicks = 0;
    window.controlClicks = 0;
    window.controlBlurs = 0;
    window.boostStartedAt = null;
    window.pressStartedAt = null;
    function toggle() { if (video.paused) video.play(); else video.pause(); }
    document.querySelector(".cjp__ui-control-bg").addEventListener("click", () => {
      window.surfaceClicks += 1;
      toggle();
    });
    document.querySelector(".con__togglePlay").addEventListener("click", () => {
      window.controlClicks += 1;
      toggle();
    });
    document.querySelector("#outside").addEventListener("click", () => window.controlClicks += 1);
    document.querySelector(".con__togglePlay").addEventListener("blur", () => window.controlBlurs += 1);
    document.querySelector("#fullscreen").addEventListener("click", () => {
      document.querySelector(".cjp-wrap").requestFullscreen();
    });
    document.addEventListener("mousedown", () => { window.pressStartedAt = performance.now(); });
    video.addEventListener("ratechange", () => {
      if (video.playbackRate === 2) window.boostStartedAt = performance.now();
    });
  </script>
</body></html>`;

async function run() {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "tving2x-smoke-"));
  let context;
  try {
    const { archivePath } = buildPackage({ outputDirectory: directory });
    const extension = path.join(directory, "extension");
    execFileSync("unzip", ["-q", archivePath, "-d", extension]);
    const clip = path.join(directory, "clip.webm");
    execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "color=c=black:s=640x360:r=10",
      "-t", "30", "-c:v", "libvpx-vp9", "-an", clip]);
    const executablePath = process.env.CHROME_PATH || (process.platform === "darwin"
      ? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" : chromium.executablePath());
    context = await chromium.launchPersistentContext("", {
      executablePath,
      headless: true,
      viewport: { width: 1200, height: 800 },
      ignoreDefaultArgs: ["--disable-extensions"],
      args: ["--enable-unsafe-extension-debugging", "--autoplay-policy=no-user-gesture-required"]
    });
    const session = await context.browser().newBrowserCDPSession();
    await session.send("Extensions.loadUnpacked", { path: extension });
    // Exercise the real manifest match in a disposable profile. Serve every page request locally.
    await context.route("**/*", route => {
      const url = route.request().url();
      if (url === origin + "/") return route.fulfill({ contentType: "text/html", body: fixture });
      if (url === origin + "/clip.webm") return route.fulfill({ contentType: "video/webm", path: clip });
      return route.abort();
    });
    const page = await context.newPage();
    await page.goto(origin + "/");
    await page.waitForFunction(() => Number.isFinite(document.querySelector("video").duration));
    const state = () => page.evaluate(() => ({
      rate: document.querySelector("video").playbackRate,
      paused: document.querySelector("video").paused,
      clicks: window.surfaceClicks,
      controlClicks: window.controlClicks,
      controlBlurs: window.controlBlurs,
      badge: document.querySelector("#tving-hold2x-overlay")?.classList.contains("is-visible") || false
    }));
    async function baseline(paused = false) {
      await page.evaluate(async (paused) => {
        const video = document.querySelector("video");
        video.playbackRate = 1.25;
        if (paused) video.pause(); else await video.play();
      }, paused);
    }
    async function hold(paused = false) {
      await baseline(paused);
      const before = await state();
      await page.mouse.move(250, 180);
      await page.mouse.down();
      await page.waitForFunction(() => document.querySelector("video").playbackRate === 2 &&
        window.boostStartedAt >= window.pressStartedAt);
      const timing = await page.evaluate(() => window.boostStartedAt - window.pressStartedAt);
      assert.ok(timing >= 490, "The boost must not activate before the 500 ms timer.");
      assert.equal((await state()).paused, false);
      assert.equal((await state()).badge, true);
      await page.mouse.up();
      const after = await state();
      assert.equal(after.rate, 1.25);
      assert.equal(after.paused, paused);
      assert.equal(after.clicks, before.clicks);
      assert.equal(after.badge, false);
    }

    await baseline();
    await page.mouse.click(250, 180);
    assert.equal((await state()).paused, true);
    await page.mouse.click(250, 180);
    assert.equal((await state()).paused, false);
    assert.equal((await state()).clicks, 2);
    console.log("PASS: short clicks preserve native pause/play.");

    await hold(false);
    await hold(true);
    console.log("PASS: mouse holds play at 2x and restore both playing and paused states.");

    await baseline();
    await page.mouse.move(250, 180);
    await page.mouse.down();
    await page.mouse.move(260, 180);
    await page.waitForTimeout(550);
    assert.equal((await state()).rate, 1.25);
    await page.mouse.up();
    console.log("PASS: native pre-activation movement of 10 px cancels the hold.");

    await baseline();
    await page.mouse.move(250, 180);
    await page.mouse.down();
    await page.mouse.move(255, 180);
    await page.mouse.move(260, 180);
    await page.mouse.move(265, 180);
    await page.waitForFunction(() => document.querySelector("video").playbackRate === 2);
    await page.mouse.move(1000, 600);
    assert.equal((await state()).rate, 2);
    await page.mouse.up();
    assert.equal((await state()).rate, 1.25);
    console.log("PASS: small incremental movement remains eligible; outside release restores speed.");

    for (let index = 0; index < 5; index += 1) {
      await page.locator(".con__togglePlay").click();
      await hold();
    }
    assert.equal((await state()).controlBlurs, 5);
    console.log("PASS: five consecutive control-click -> hold gestures work through native button blur.");

    const surface = page.locator(".cjp__ui-control-bg");
    const playButton = page.locator(".con__togglePlay");
    const clicksBeforeEnter = (await state()).controlClicks;
    await surface.focus();
    await page.keyboard.press("Tab");
    assert.equal(await playButton.evaluate(button => button === document.activeElement), true);
    await page.keyboard.press("Enter");
    assert.equal((await state()).controlClicks, clicksBeforeEnter + 1);
    assert.equal((await state()).paused, true);
    console.log("PASS: Enter activates the player button after a mouse hold.");

    await page.locator("#fullscreen").click();
    await page.waitForFunction(() => Boolean(document.fullscreenElement));
    await baseline();
    await page.mouse.move(250, 180);
    await page.mouse.down();
    await page.waitForFunction(() => document.querySelector("video").playbackRate === 2);
    assert.equal(await page.evaluate(() => document.fullscreenElement.contains(
      document.querySelector("#tving-hold2x-overlay"))), true);
    await page.mouse.up();
    assert.equal((await state()).rate, 1.25);
    await page.evaluate(() => document.exitFullscreen());
    console.log("PASS: the TVING badge remains in the fullscreen host.");

    await surface.focus();
    await baseline();
    await page.keyboard.down("Space");
    assert.equal((await state()).paused, false);
    await page.keyboard.up("Space");
    assert.equal((await state()).paused, true);
    await page.keyboard.press("Space");
    assert.equal((await state()).paused, false);
    for (const paused of [false, true]) {
      await baseline(paused);
      await page.keyboard.down("Space");
      await page.waitForFunction(() => document.querySelector("video").playbackRate === 2);
      assert.equal((await state()).paused, false);
      await page.keyboard.up("Space");
      assert.equal((await state()).paused, paused);
      assert.equal((await state()).rate, 1.25);
    }
    console.log("PASS: short and long Space gestures match the saved playback state.");

    for (const active of [false, true]) {
      await baseline(true);
      await surface.focus();
      const before = await state();
      await page.keyboard.down("Space");
      if (active) await page.waitForFunction(() => document.querySelector("video").playbackRate === 2);
      await page.keyboard.press("Tab");
      // The player controls are hidden during a boost, so Tab reaches the outside button.
      const target = active ? page.locator("#outside") : playButton;
      assert.equal(await target.evaluate(button => button === document.activeElement), true);
      await page.keyboard.down("Space"); // Auto-repeat after the focus change.
      await page.keyboard.up("Space");
      if (!active) await page.waitForTimeout(550);
      const after = await state();
      assert.equal(after.controlClicks, before.controlClicks);
      assert.equal(after.paused, true);
      assert.equal(after.rate, 1.25);
      assert.equal(after.badge, false);
    }
    console.log("PASS: Tab during a pending or active Space hold leaves no playback or button activation.");

    await page.locator("#text").focus();
    await page.keyboard.type("a b");
    assert.equal(await page.locator("#text").inputValue(), "a b");
    assert.equal((await state()).rate, 1.25);
    console.log("PASS: typing and form controls are unaffected.");
  } finally {
    if (context) await context.close();
    fs.rmSync(directory, { recursive: true, force: true });
  }
}

run().catch((error) => { console.error(error); process.exitCode = 1; });
