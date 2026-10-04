"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const source = fs.readFileSync(path.join(__dirname, "../chrome-extension/content.js"), "utf8");

// Run the complete content script with a small DOM and a deterministic hold timer.
function createPlayer() {
  const documentListeners = new Map();
  const windowListeners = new Map();
  const timers = new Map();
  let clock = 1000;
  let nextTimerId = 0;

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
    }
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
    MutationObserver: class { observe() {} disconnect() {} }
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
      clientX: 200, clientY: 180, defaultPrevented: false, stopped: false,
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
    blur: () => windowListeners.get("blur")(),
    badgeVisible: () => document.getElementById("tving-hold2x-overlay")?.classList.contains("is-visible") || false
  };
}

test("short clicks keep normal behavior without boost or pointer capture", () => {
  const p = createPlayer();
  p.dispatch("pointerdown");
  p.advance(60);
  p.dispatch("pointerup");
  assert.equal(p.video.playbackRate, 1.25);
  assert.equal(p.root.captureCalls, 0);
  assert.equal(p.dispatch("click").defaultPrevented, false);
  p.advance(500);
  assert.equal(p.video.playbackRate, 1.25);
});

test("a boosted release restores speed and suppresses only its release-click", () => {
  const p = createPlayer();
  p.dispatch("pointerdown");
  p.advance(280);
  assert.equal(p.video.playbackRate, 2);
  assert.equal(p.badgeVisible(), true);
  p.dispatch("pointerup");
  assert.equal(p.video.playbackRate, 1.25);
  assert.equal(p.badgeVisible(), false);
  assert.equal(p.root.captureId, null);
  const click = p.dispatch("click");
  assert.equal(click.defaultPrevented, true);
  assert.equal(click.stopped, true);
  assert.equal(p.dispatch("click").defaultPrevented, false);
});

test("canceling before activation leaves clicks and speed alone", () => {
  const p = createPlayer();
  p.dispatch("pointerdown");
  p.advance(100);
  p.dispatch("pointercancel");
  p.advance(300);
  assert.equal(p.video.playbackRate, 1.25);
  assert.equal(p.dispatch("click").defaultPrevented, false);
});

test("canceling an active hold restores speed without blocking the next click", () => {
  const p = createPlayer();
  p.dispatch("pointerdown");
  p.advance(280);
  p.dispatch("pointercancel");
  assert.equal(p.video.playbackRate, 1.25);
  assert.equal(p.badgeVisible(), false);
  assert.equal(p.root.captureId, null);
  assert.equal(p.dispatch("click", p.control).defaultPrevented, false);
});

for (const target of ["surface", "control", "outside"]) {
  test("a fresh press on " + target + " clears an unconsumed release-click guard", () => {
    const p = createPlayer();
    p.dispatch("pointerdown");
    p.advance(280);
    p.dispatch("pointerup");
    // Intentionally omit the original release-click, then start a new gesture.
    p.dispatch("pointerdown", p[target]);
    p.advance(60);
    p.dispatch("pointerup", p[target]);
    assert.equal(p.dispatch("click", p.control).defaultPrevented, false);
    assert.equal(p.video.playbackRate, 1.25);
  });
}

test("unrelated pointer endings do not end the active hold", () => {
  const p = createPlayer();
  p.dispatch("pointerdown");
  p.advance(280);
  p.dispatch("pointercancel", p.surface, { pointerId: 2 });
  assert.equal(p.video.playbackRate, 2);
  p.dispatch("pointerup");
  assert.equal(p.video.playbackRate, 1.25);
  assert.equal(p.dispatch("click").defaultPrevented, true);
});

test("secondary presses do not erase the active release-click guard", () => {
  const p = createPlayer();
  p.dispatch("pointerdown");
  p.advance(280);
  p.dispatch("pointerup");
  p.dispatch("pointerdown", p.control, { button: 2 });
  assert.equal(p.dispatch("click").defaultPrevented, true);
});

test("window blur restores speed without blocking a new click", () => {
  const p = createPlayer();
  p.dispatch("pointerdown");
  p.advance(280);
  p.blur();
  assert.equal(p.video.playbackRate, 1.25);
  assert.equal(p.badgeVisible(), false);
  assert.equal(p.dispatch("click", p.control).defaultPrevented, false);
});
