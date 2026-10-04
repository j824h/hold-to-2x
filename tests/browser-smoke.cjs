"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const http = require("node:http");
const { execFileSync } = require("node:child_process");
const { chromium } = require("playwright");

const source = fs.readFileSync(path.join(__dirname, "../chrome-extension/content.js"), "utf8");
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
  let server;
  let browser;
  try {
    const clip = path.join(directory, "clip.webm");
    execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "color=c=black:s=640x360:r=10",
      "-t", "30", "-c:v", "libvpx-vp9", "-an", clip]);
    server = http.createServer((request, response) => {
      response.setHeader("Content-Type", request.url === "/clip.webm" ? "video/webm" : "text/html");
      response.end(request.url === "/clip.webm" ? fs.readFileSync(clip) : fixture);
    });
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    browser = await chromium.launch({
      executablePath: process.env.CHROME_PATH || (process.platform === "darwin"
        ? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" : undefined),
      headless: true,
      args: ["--autoplay-policy=no-user-gesture-required"]
    });
    const page = await browser.newPage({ viewport: { width: 1200, height: 800 } });
    await page.addInitScript({ content: source });
    await page.goto("http://127.0.0.1:" + server.address().port);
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
      await page.waitForFunction(() => document.querySelector("video").playbackRate === 2);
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

    await page.locator(".cjp__ui-control-bg").focus();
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

    await page.locator("#text").focus();
    await page.keyboard.type("a b");
    assert.equal(await page.locator("#text").inputValue(), "a b");
    assert.equal((await state()).rate, 1.25);
    console.log("PASS: typing and form controls are unaffected.");
  } finally {
    if (browser) await browser.close();
    if (server) await new Promise((resolve) => server.close(resolve));
    fs.rmSync(directory, { recursive: true, force: true });
  }
}

run().catch((error) => { console.error(error); process.exitCode = 1; });
