"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const crypto = require("node:crypto");

const source = fs.readFileSync(path.join(__dirname, "../chrome-extension/content.js"), "utf8");

// Run the complete content script with a small DOM and a deterministic hold timer.
function createPlayer(options = {}) {
  const documentListeners = new Map();
  const windowListeners = new Map();
  const timers = new Map();
  let clock = 1000;
  let nextTimerId = 0;
  const observers = new Set();

  class Element {
    constructor(tagName, className = "") {
      this.tagName = tagName;
      this.className = className;
      this.children = [];
      this.parentElement = null;
      this.isConnected = true;
      this.style = {};
      this.captureId = null;
      this.captureCalls = 0;
      const classes = new Set();
      this.classList = {
        add: (name) => classes.add(name),
        remove: (name) => classes.delete(name),
        contains: (name) => classes.has(name)
      };
    }

    appendChild(child) {
      child.parentElement = this;
      this.children.push(child);
      return child;
    }

    closest(selectors) {
      for (let node = this; node; node = node.parentElement) {
        if (selectors.split(",").some((selector) =>
          selector === node.tagName ||
          (selector.startsWith(".") && node.className.split(" ").includes(selector.slice(1)))
        )) return node;
      }
      return null;
    }

    querySelectorAll(selector) {
      return this.children.flatMap((child) => [
        ...(selector === child.tagName ? [child] : []),
        ...child.querySelectorAll(selector)
      ]);
    }

    contains(target) {
      for (let node = target; node; node = node.parentElement) {
        if (node === this) return true;
      }
      return false;
    }

    getBoundingClientRect() {
      return { left: 0, top: 0, right: 800, bottom: 450, width: 800, height: 450 };
    }

    setAttribute() {}
    setPointerCapture(id) { this.captureId = id; this.captureCalls += 1; }
    hasPointerCapture(id) { return this.captureId === id; }
    releasePointerCapture() { this.captureId = null; }
  }

  class HTMLVideoElement extends Element {
    constructor() {
      super("video");
      this.playbackRate = 1.25;
      this.paused = options.paused || false;
      this.duration = 120;
      this.ended = false;
      this.error = null;
      this.playCalls = 0;
      this.pauseCalls = 0;
    }

    play() { this.playCalls += 1; this.paused = false; return Promise.resolve(); }
    pause() { this.pauseCalls += 1; this.paused = true; }
  }

  const html = new Element("html");
  const root = html.appendChild(new Element("div", "cjp-wrap"));
  const video = root.appendChild(new HTMLVideoElement());
  const surface = root.appendChild(new Element("div", "cjp__ui-control-bg"));
  const control = root.appendChild(new Element("button", "con__togglePlay"));
  const outside = html.appendChild(new Element("button"));
  const document = {
    documentElement: html,
    hidden: false,
    fullscreenElement: null,
    addEventListener: (type, listener) => documentListeners.set(type, listener),
    createElement: (tagName) => new Element(tagName),
    getElementById: (id) => [html, ...html.querySelectorAll("div"), ...html.querySelectorAll("style")]
      .find((element) => element.id === id) || null,
    querySelectorAll: (selector) => html.querySelectorAll(selector)
  };

  const setTimeout = (callback, delay) => {
    const id = ++nextTimerId;
    timers.set(id, { callback, due: clock + delay });
    return id;
  };
  const context = vm.createContext({
    document,
    Element,
    HTMLVideoElement,
    window: {
      setTimeout,
      addEventListener: (type, listener) => windowListeners.set(type, listener),
      getComputedStyle: () => ({ display: "block", visibility: "visible", opacity: "1" })
    },
    clearTimeout: (id) => timers.delete(id),
    performance: { now: () => clock },
    requestAnimationFrame: () => 1,
    cancelAnimationFrame() {},
    MutationObserver: class {
      constructor(callback) { this.callback = callback; }
      observe() { observers.add(this); }
      disconnect() { observers.delete(this); }
    }
  });
  vm.runInContext(source, context, { filename: "content.js" });

  function advance(milliseconds) {
    const end = clock + milliseconds;
    while (true) {
      const pending = [...timers].filter(([, timer]) => timer.due <= end)
        .sort((a, b) => a[1].due - b[1].due)[0];
      if (!pending) break;
      clock = pending[1].due;
      timers.delete(pending[0]);
      pending[1].callback();
    }
    clock = end;
  }

  function dispatch(type, target = surface, options = {}) {
    const event = {
      type, target, pointerId: 1, isPrimary: true, button: 0,
      clientX: 200, clientY: 180, pageX: 200, pageY: 180,
      code: "Space", keyCode: 32, repeat: false,
      defaultPrevented: false, stopped: false,
      preventDefault() { this.defaultPrevented = true; },
      stopImmediatePropagation() { this.stopped = true; },
      composedPath() {
        const nodes = [];
        for (let node = target; node; node = node.parentElement) nodes.push(node);
        return nodes;
      },
      ...options
    };
    documentListeners.get(type)?.(event);
    return event;
  }

  return {
    video, root, surface, control, outside, advance, dispatch,
    document,
    blur: (target = context.window) => windowListeners.get("blur")?.({ target }),
    mutate: () => [...observers].forEach((observer) => observer.callback()),
    replaceVideo: () => {
      video.isConnected = false;
      root.children.splice(root.children.indexOf(video), 1);
      const replacement = root.appendChild(new HTMLVideoElement());
      replacement.playbackRate = 1.5;
      [...observers].forEach((observer) => observer.callback());
      return replacement;
    },
    listeners: [...documentListeners.keys()],
    badgeVisible: () => document.getElementById("tving-hold2x-overlay")?.classList.contains("is-visible") || false
  };
}

test("short clicks keep normal behavior without boost or pointer capture", () => {
  const p = createPlayer();
  p.dispatch("mousedown");
  p.advance(60);
  p.dispatch("mouseup");
  assert.equal(p.video.playbackRate, 1.25);
  assert.equal(p.root.captureCalls, 0);
  assert.equal(p.dispatch("click").defaultPrevented, false);
  p.advance(500);
  assert.equal(p.video.playbackRate, 1.25);
});

test("the hold activates at exactly YouTube's 500 ms threshold", () => {
  const p = createPlayer();
  p.dispatch("mousedown");
  p.advance(499);
  assert.equal(p.video.playbackRate, 1.25);
  assert.equal(p.badgeVisible(), false);
  p.advance(1);
  assert.equal(p.video.playbackRate, 2);
  assert.equal(p.badgeVisible(), true);
  assert.equal(p.root.captureCalls, 0);
});

test("release restores speed; the consumed-press flag lasts until the next player mousedown", () => {
  const p = createPlayer();
  p.dispatch("mousedown");
  p.advance(500);
  p.dispatch("mouseup");
  assert.equal(p.video.playbackRate, 1.25);
  assert.equal(p.badgeVisible(), false);
  assert.equal(p.root.captureId, null);
  const click = p.dispatch("click");
  assert.equal(click.defaultPrevented, true);
  assert.equal(click.stopped, true);
  p.advance(5000);
  assert.equal(p.dispatch("click").defaultPrevented, true);
  p.dispatch("mousedown");
  p.dispatch("mouseup");
  assert.equal(p.dispatch("click").defaultPrevented, false);
});

test("a mouse hold suppresses its release click but allows keyboard activation of player buttons", () => {
  const p = createPlayer();
  p.dispatch("mousedown");
  p.advance(500);
  p.dispatch("mouseup");
  assert.equal(p.dispatch("click", p.surface, { detail: 1 }).defaultPrevented, true);
  const click = p.dispatch("click", p.control, { detail: 0 });
  assert.equal(click.defaultPrevented, false);
  assert.equal(click.stopped, false);
});

test("movement of exactly 10 px before activation cancels the hold", () => {
  const p = createPlayer();
  p.dispatch("mousedown");
  p.advance(100);
  p.dispatch("mousemove", p.surface, { pageX: 210 });
  p.advance(500);
  assert.equal(p.video.playbackRate, 1.25);
  assert.equal(p.dispatch("click").defaultPrevented, false);
});

test("movement below 10 px updates the comparison point, not the original press", () => {
  const p = createPlayer();
  p.dispatch("mousedown");
  for (const pageX of [209, 218, 227, 236]) p.dispatch("mousemove", p.surface, { pageX });
  p.advance(500);
  assert.equal(p.video.playbackRate, 2);
});

test("diagonal movement uses Euclidean distance", () => {
  const p = createPlayer();
  p.dispatch("mousedown");
  p.dispatch("mousemove", p.surface, { pageX: 206, pageY: 188 });
  p.advance(500);
  assert.equal(p.video.playbackRate, 1.25);
});

test("movement after activation does not cancel the boost; document mouseup restores it", () => {
  const p = createPlayer();
  p.dispatch("mousedown");
  p.advance(500);
  p.dispatch("mousemove", p.outside, { pageX: 1800, pageY: 1200 });
  assert.equal(p.video.playbackRate, 2);
  p.dispatch("mouseup", p.outside);
  assert.equal(p.video.playbackRate, 1.25);
});

for (const target of ["surface", "control", "outside"]) {
  test("a fresh " + target + " press does not block the next player control click", () => {
    const p = createPlayer();
    p.dispatch("mousedown");
    p.advance(500);
    p.dispatch("mouseup");
    // Intentionally omit the original release-click, then start a new gesture.
    p.dispatch("mousedown", p[target]);
    p.advance(60);
    p.dispatch("mouseup", p[target]);
    p.dispatch("mousedown", p.control);
    assert.equal(p.dispatch("click", p.control).defaultPrevented, false);
    assert.equal(p.video.playbackRate, 1.25);
  });
}

test("pointer events and pointer cancellation are not a second gesture system", () => {
  const p = createPlayer();
  p.dispatch("pointerdown");
  p.advance(500);
  assert.equal(p.video.playbackRate, 1.25);
  assert.equal(p.listeners.includes("pointercancel"), false);
});

test("a right-button player mousedown resets the click flag without starting a hold", () => {
  const p = createPlayer();
  p.dispatch("mousedown");
  p.advance(500);
  p.dispatch("mouseup");
  p.dispatch("mousedown", p.control, { button: 2 });
  assert.equal(p.dispatch("click").defaultPrevented, false);
  p.advance(500);
  assert.equal(p.video.playbackRate, 1.25);
});

test("neither a button blur nor window blur introduces an extra cancellation rule", () => {
  const p = createPlayer();
  p.dispatch("mousedown");
  p.blur(p.control);
  p.advance(500);
  p.blur();
  assert.equal(p.video.playbackRate, 2);
  p.dispatch("mouseup");
  assert.equal(p.video.playbackRate, 1.25);
  assert.equal(p.badgeVisible(), false);
});

for (const paused of [false, true]) {
  test("a " + (paused ? "paused" : "playing") + " video plays at 2x and restores its saved paused state", () => {
    const p = createPlayer({ paused });
    p.dispatch("mousedown");
    p.advance(500);
    assert.equal(p.video.paused, false);
    assert.equal(p.video.playCalls, 1);
    p.dispatch("mouseup");
    assert.equal(p.video.paused, paused);
    assert.equal(p.video.playbackRate, 1.25);
  });
}

test("speed and paused state are sampled at activation, not at mousedown", () => {
  const p = createPlayer();
  p.dispatch("mousedown");
  p.video.playbackRate = 1.5;
  p.video.paused = true;
  p.advance(500);
  p.dispatch("mouseup");
  assert.equal(p.video.playbackRate, 1.5);
  assert.equal(p.video.paused, true);
});

test("external rate changes during a hold are not overwritten until release", () => {
  const p = createPlayer();
  p.dispatch("mousedown");
  p.advance(500);
  p.video.playbackRate = 1.75;
  p.dispatch("ratechange", p.video);
  assert.equal(p.video.playbackRate, 1.75);
  p.dispatch("mouseup");
  assert.equal(p.video.playbackRate, 1.25);
});

test("a replacement retains the one saved pre-hold speed", () => {
  const p = createPlayer();
  p.dispatch("mousedown");
  p.advance(500);
  const replacement = p.replaceVideo();
  assert.equal(replacement.playbackRate, 2);
  p.dispatch("mouseup");
  assert.equal(replacement.playbackRate, 1.25);
});

for (const active of [false, true]) {
  test("hiding the page cancels " + (active ? "an active" : "a pending") + " hold", () => {
    const p = createPlayer();
    p.dispatch("mousedown");
    p.advance(active ? 500 : 100);
    p.document.hidden = true;
    p.dispatch("visibilitychange");
    p.advance(500);
    assert.equal(p.video.playbackRate, 1.25);
    assert.equal(p.badgeVisible(), false);
  });
}

for (const state of ["live", "ended", "error", "pip"]) {
  test(state + " playback cannot start a hold", () => {
    const p = createPlayer();
    if (state === "live") p.video.duration = Infinity;
    if (state === "ended") p.video.ended = true;
    if (state === "error") p.video.error = {};
    if (state === "pip") p.document.pictureInPictureElement = p.video;
    p.dispatch("mousedown");
    p.advance(500);
    assert.equal(p.video.playbackRate, 1.25);
  });
}

test("controls are hidden while boosting and shown on release", () => {
  const p = createPlayer();
  p.root.classList.add("uihide");
  p.dispatch("mousedown");
  p.advance(500);
  assert.equal(p.root.classList.contains("tving-hold2x-active"), true);
  p.dispatch("mouseup");
  assert.equal(p.root.classList.contains("tving-hold2x-active"), false);
  assert.equal(p.root.classList.contains("uihide"), false);
});

test("fullscreen still hosts the TVING badge", () => {
  const p = createPlayer();
  p.document.fullscreenElement = p.root;
  p.dispatch("mousedown");
  p.advance(500);
  assert.equal(p.document.getElementById("tving-hold2x-overlay").parentElement, p.root);
});

for (const paused of [false, true]) {
  test("a short Space press toggles a " + (paused ? "paused" : "playing") + " video on keyup", () => {
    const p = createPlayer({ paused });
    assert.equal(p.dispatch("keydown").defaultPrevented, true);
    p.advance(100);
    assert.equal(p.video.paused, paused);
    assert.equal(p.dispatch("keyup").defaultPrevented, true);
    assert.equal(p.video.paused, !paused);
    assert.equal(p.video.playbackRate, 1.25);
  });

  test("a held Space press restores a " + (paused ? "paused" : "playing") + " video without a keyup toggle", () => {
    const p = createPlayer({ paused });
    p.dispatch("keydown");
    p.advance(500);
    assert.equal(p.video.playbackRate, 2);
    assert.equal(p.video.paused, false);
    p.dispatch("keyup");
    assert.equal(p.video.playbackRate, 1.25);
    assert.equal(p.video.paused, paused);
  });
}

test("repeated Space keydowns do not restart the 500 ms timer", () => {
  const p = createPlayer();
  p.dispatch("keydown");
  p.advance(300);
  p.dispatch("keydown", p.surface, { repeat: true });
  p.advance(200);
  assert.equal(p.video.playbackRate, 2);
});

test("Space on a button or modified Space is left to the page", () => {
  const p = createPlayer();
  assert.equal(p.dispatch("keydown", p.control).defaultPrevented, false);
  assert.equal(p.dispatch("keydown", p.control, { repeat: true }).defaultPrevented, false);
  assert.equal(p.dispatch("keyup", p.control).defaultPrevented, false);
  assert.equal(p.dispatch("keydown", p.surface, { ctrlKey: true }).defaultPrevented, false);
  p.advance(500);
  assert.equal(p.video.playbackRate, 1.25);
});

for (const active of [false, true]) {
  test("releasing Space on a button cancels " + (active ? "an active" : "a pending") + " hold without toggling", () => {
    const p = createPlayer({ paused: true });
    p.dispatch("keydown");
    p.advance(active ? 500 : 100);
    assert.equal(p.video.playbackRate, active ? 2 : 1.25);
    const button = active ? p.outside : p.control;
    assert.equal(p.dispatch("keydown", button, { repeat: true }).defaultPrevented, true);
    assert.equal(p.dispatch("keyup", button).defaultPrevented, true);
    p.advance(500);
    assert.equal(p.video.playbackRate, 1.25);
    assert.equal(p.video.paused, true);
    assert.equal(p.video.playCalls, active ? 1 : 0);
    assert.equal(p.badgeVisible(), false);
    assert.equal(p.dispatch("keyup").defaultPrevented, false);
  });
}

test("mouse and Space share a timer rather than restarting each other's holds", () => {
  const p = createPlayer();
  p.dispatch("keydown");
  p.advance(300);
  p.dispatch("mousedown");
  p.advance(200);
  assert.equal(p.video.playbackRate, 2);
  p.dispatch("mouseup");
  p.dispatch("keyup");
  assert.equal(p.video.paused, false);
  assert.equal(p.dispatch("click").defaultPrevented, true);
});

test("any global keyup ends a mouse boost, as in YouTube's OfV handler", () => {
  const p = createPlayer();
  p.dispatch("mousedown");
  p.advance(500);
  p.dispatch("keyup", p.surface, { code: "ShiftLeft", keyCode: 16 });
  assert.equal(p.video.playbackRate, 1.25);
  assert.equal(p.dispatch("click").defaultPrevented, true);
});

// Optional differential test: run the actual pinned YouTube methods with mock player APIs.
// No downloaded code is packaged with or loaded by the extension.
function createYouTubeReference(playerSource, paused) {
  function between(start, end) {
    const from = playerSource.indexOf(start);
    const to = playerSource.indexOf(end, from + start.length);
    assert.ok(from >= 0 && to > from, "Pinned YouTube method not found: " + start);
    return playerSource.slice(from + start.length, to);
  }
  let rate = 1.25;
  let hidden = false;
  let remaining = null;
  let badge = false;
  const handlers = new Map();
  const mouse = { p9: false };
  const keyboard = { yo: false };
  const api = {
    getPlaybackRate: () => rate,
    setPlaybackRate: (value) => { rate = value; },
    getPlayerStateObject: () => ({ isPaused: () => paused }),
    playVideo: () => { paused = false; },
    pauseVideo: () => { paused = true; },
    hideControls() {}, showControls() {},
    getVideoData: () => ({ isLivePlayback: false, fb: () => false }),
    Te: () => false, getPresentingPlayerType: () => 1,
    isEmbedsShortsMode: () => false, rE: () => ({ hidden })
  };
  const module = {
    api, N: false, B: false, X: "2x", jD: () => false, K: () => false,
    U: {
      subscribe: (name, callback, owner) => handlers.set(name, callback.bind(owner)),
      unsubscribe: (name) => handlers.delete(name)
    },
    delay: {
      isActive: () => remaining !== null,
      start: () => { remaining = 500; },
      stop: () => { remaining = null; }
    },
    speedmasterUserEdu: {
      element: {}, U: {}, G: { logVisibility: () => { badge = true; } },
      eH: () => { badge = false; }
    }
  };
  const reference = vm.createContext({
    g: {
      hq: (delay) => { if (!delay.isActive()) delay.start(); },
      e$() {}, xo: () => false, IT: () => ({ y5: () => false })
    },
    pO: () => false,
    AGM: (visibility) => !visibility.hidden
  });
  vm.runInContext(
    "var R_=" + between("R_=", ";\nOfV=") + ";" +
    "var OfV=" + between("OfV=", ";\nQr=") + ";" +
    "var Qr=" + between("Qr=", ";\nc2Y=") + ";" +
    "var start=" + between("Pb.prototype.fv=", ";\nPb.prototype.XB=") + ";" +
    "var activate=" + between("Pb.prototype.XB=", ";\nPb.prototype.S=") + ";" +
    "var move=" + between("Pb.prototype.S=", ";\nPb.prototype.D=") + ";" +
    "var end=" + between("Pb.prototype.D=", ";g.A(c2Y,") + ";",
    reference, { timeout: 1000 }
  );
  module.fv = reference.start;
  module.XB = reference.activate;
  module.S = reference.move;
  module.D = reference.end;
  reference.Qr(module);

  return {
    advance: (elapsed) => {
      if (remaining === null) return;
      remaining -= elapsed;
      if (remaining <= 0) { remaining = null; module.XB(); }
    },
    dispatch: (type, options = {}) => {
      const target = options.target || "surface";
      let blocked = false;
      if (type === "mousedown") {
        if (target !== "outside") { mouse.p9 = false; module.Z = mouse; }
        if (target === "surface" && (options.button === undefined || options.button === 0)) {
          handlers.get("dragstart")?.(options.pageX ?? 200, options.pageY ?? 180);
        }
      } else if (type === "mousemove") {
        handlers.get("dragmove")?.(options.pageX ?? 200, options.pageY ?? 180);
      } else if (type === "mouseup") {
        handlers.get("dragend")?.();
      } else if (type === "click") {
        blocked = target !== "outside" && mouse.p9;
      } else if (type === "keydown") {
        if (!options.repeat) keyboard.yo = false;
        if (target === "surface" && !options.ctrlKey && !options.defaultPrevented) {
          module.Rp = keyboard;
          reference.OfV(module, { keyCode: options.keyCode ?? 32, repeat: options.repeat }, false, true);
          blocked = (options.keyCode ?? 32) === 32;
        }
      } else if (type === "keyup" && target === "surface") {
        reference.OfV(module, { keyCode: options.keyCode ?? 32 }, false, false);
        if ((options.keyCode ?? 32) === 32) {
          blocked = true;
          if (!keyboard.yo) paused = !paused;
        }
      }
      return blocked;
    },
    hide: () => { hidden = true; reference.Qr(module); },
    setRate: (value) => { rate = value; },
    snapshot: () => ({ rate, paused, badge })
  };
}

const youtubeSourcePath = process.env.YOUTUBE_PLAYER_SOURCE;
test("differential traces match the actual YouTube hold methods", { skip: !youtubeSourcePath }, () => {
  const playerSource = fs.readFileSync(youtubeSourcePath, "utf8");
  assert.equal(crypto.createHash("sha256").update(playerSource).digest("hex"),
    "8c5b9689d3704f4a0d4473ceb4b2b1596df578cfa4088a2f51f8ab117af976bc");
  assert.ok(playerSource.includes("this.delay=new g.am(this.XB,500,this)"));
  const traces = [
    [["mousedown"], ["wait", 499], ["mouseup"], ["click"]],
    [["mousedown"], ["wait", 500], ["mouseup"], ["click"], ["wait", 5000], ["click"], ["mousedown"], ["mouseup"], ["click"]],
    [["mousedown"], ["mousemove", { pageX: 210 }], ["wait", 500], ["mouseup"], ["click"]],
    [["mousedown"], ["mousemove", { pageX: 206, pageY: 188 }], ["wait", 500]],
    [["mousedown"], ["mousemove", { pageX: 209 }], ["mousemove", { pageX: 218 }], ["wait", 500], ["mouseup"]],
    [["mousedown"], ["wait", 500], ["mousemove", { pageX: 2000 }], ["mouseup", { target: "outside" }]],
    [["mousedown"], ["wait", 500], ["blur"], ["mouseup"], ["click"]],
    [["mousedown"], ["wait", 500], ["mouseup"], ["mousedown", { target: "control" }], ["click", { target: "control" }]],
    [["mousedown"], ["wait", 500], ["mouseup"], ["mousedown", { button: 2 }], ["click"]],
    [["mousedown"], ["wait", 500], ["rate", 1.75], ["mouseup"], ["click"]],
    [["mousedown"], ["wait", 100], ["hide"], ["wait", 500]],
    [["mousedown"], ["wait", 500], ["hide"]],
    [["keydown"], ["wait", 100], ["keyup"]],
    [["keydown"], ["wait", 499], ["wait", 1], ["keyup"]],
    [["keydown"], ["wait", 300], ["keydown", { repeat: true }], ["wait", 200], ["keyup"]],
    [["keydown"], ["wait", 300], ["mousedown"], ["wait", 200], ["mouseup"], ["keyup"], ["click"]],
    [["mousedown"], ["wait", 300], ["keydown"], ["wait", 200], ["keyup"], ["mouseup"], ["click"]],
    [["mousedown"], ["wait", 500], ["keyup", { keyCode: 16, code: "ShiftLeft" }], ["mouseup"], ["click"]],
    [["mousedown"], ["wait", 500], ["keydown"], ["keyup"], ["mouseup"], ["click"]],
    [["keydown"], ["wait", 500], ["keydown", { keyCode: 65, code: "KeyA" }], ["keyup", { keyCode: 65, code: "KeyA" }], ["keyup"]],
    [["keydown", { target: "control" }], ["wait", 500], ["keyup", { target: "control" }]],
    [["keydown", { ctrlKey: true }], ["wait", 500]],
    [["mousedown"], ["keydown"], ["mousemove", { pageX: 210 }], ["wait", 500], ["keyup"], ["mouseup"], ["click"]]
  ];
  for (const paused of [false, true]) {
    for (const [traceIndex, trace] of traces.entries()) {
      const p = createPlayer({ paused });
      const youtube = createYouTubeReference(playerSource, paused);
      for (const [type, options] of trace) {
        const label = "trace " + traceIndex + ", initially paused=" + paused + ", step=" + type;
        if (type === "wait") { p.advance(options); youtube.advance(options); }
        else if (type === "blur") { p.blur(); }
        else if (type === "hide") {
          p.document.hidden = true;
          p.dispatch("visibilitychange");
          youtube.hide();
        } else if (type === "rate") {
          p.video.playbackRate = options;
          p.dispatch("ratechange", p.video);
          youtube.setRate(options);
        } else {
          const target = p[options?.target || "surface"];
          const { target: _target, ...eventOptions } = options || {};
          assert.equal(p.dispatch(type, target, eventOptions).defaultPrevented,
            youtube.dispatch(type, options), label + " event handling");
        }
        assert.deepEqual({ rate: p.video.playbackRate, paused: p.video.paused, badge: p.badgeVisible() },
          youtube.snapshot(), label + " playback state");
      }
    }
  }
});
