(() => {
  "use strict";

  const HOLD_DELAY_MS = 280;
  const BOOST_RATE = 2.0;
  const SUPPRESS_CLICK_WINDOW_MS = 500;
  const MIN_VISIBLE_VIDEO_AREA = 2000;

  const BASE_IGNORE_SELECTORS = [
    "a",
    "button",
    "input",
    "textarea",
    "select",
    "option",
    "label",
    "[role='button']",
    "[role='slider']",
    "[contenteditable='true']",
    "[data-no-hold-2x]"
  ];

  const TVING_CONFIG = {
    playerRootSelectors: ["[data-testid='player-video-root']", "#test", ".cjp-wrap", ".player-wrap", ".player-container"],
    controlSelectors: [
      ".con__togglePlay",
      ".con__seek-prev",
      ".con__volume",
      ".cjp-con-progress",
      ".con__volume--layer-horiz",
      ".cjp-btn__setting",
      ".cjp__setting-layer",
      ".cjp__setting-menu"
    ]
  };
  const site = TVING_CONFIG;
  const ignoreSelector = [...BASE_IGNORE_SELECTORS, ...site.controlSelectors].join(",");

  let activePointerId = null;
  let holdTimer = null;
  let activeVideo = null;
  let activeRoot = null;
  let activeCaptureElement = null;
  let rootObserver = null;
  let pointerX = 0;
  let pointerY = 0;

  let armed = false;
  let previousRate = 1;

  let suppressClickUntil = 0;
  let suppressClickRoot = null;

  function nowMs() {
    return typeof performance !== "undefined" ? performance.now() : Date.now();
  }

  function isVisibleElement(element) {
    if (!(element instanceof Element)) {
      return false;
    }

    const rect = element.getBoundingClientRect();
    if (rect.width <= 1 || rect.height <= 1) {
      return false;
    }

    const style = window.getComputedStyle(element);
    if (style.display === "none" || style.visibility === "hidden" || style.opacity === "0") {
      return false;
    }

    return true;
  }

  function pointInRect(x, y, rect) {
    return x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom;
  }

  function distanceToRect(x, y, rect) {
    const dx = Math.max(rect.left - x, 0, x - rect.right);
    const dy = Math.max(rect.top - y, 0, y - rect.bottom);
    return Math.hypot(dx, dy);
  }

  function scoreVideo(video, x, y, requirePointInside) {
    const rect = video.getBoundingClientRect();
    const area = rect.width * rect.height;

    if (!isVisibleElement(video) || area < MIN_VISIBLE_VIDEO_AREA) {
      return Number.NEGATIVE_INFINITY;
    }

    const containsPoint = pointInRect(x, y, rect);
    if (requirePointInside && !containsPoint) {
      return Number.NEGATIVE_INFINITY;
    }

    const distance = distanceToRect(x, y, rect);
    const containsBonus = containsPoint ? 1e9 : 0;

    return containsBonus + area - distance * 2000;
  }

  function bestVideo(videos, x, y, requirePointInside) {
    let winner = null;
    let best = Number.NEGATIVE_INFINITY;

    for (const video of videos) {
      const score = scoreVideo(video, x, y, requirePointInside);
      if (score > best) {
        best = score;
        winner = video;
      }
    }

    return winner;
  }

  function findPlayerRootFromElement(element) {
    if (!(element instanceof Element)) {
      return null;
    }

    for (const selector of site.playerRootSelectors) {
      const root = element.closest(selector);
      if (root) {
        return root;
      }
    }

    return element.closest("video");
  }

  function findVideoInRoot(root, x, y) {
    if (!root) {
      return null;
    }

    if (root instanceof HTMLVideoElement) {
      return root;
    }

    const candidates = Array.from(root.querySelectorAll("video"));
    if (candidates.length === 0) {
      return null;
    }

    return bestVideo(candidates, x, y, false) || candidates[0];
  }

  function findBestVideoNearPoint(x, y, requirePointInside) {
    const allVideos = Array.from(document.querySelectorAll("video"));
    if (allVideos.length === 0) {
      return null;
    }

    return bestVideo(allVideos, x, y, requirePointInside);
  }

  function eventHitsIgnoredControl(element) {
    if (!(element instanceof Element)) {
      return false;
    }

    return ignoreSelector.length > 0 && Boolean(element.closest(ignoreSelector));
  }

  function resolvePressContext(event) {
    if (!(event.target instanceof Element)) {
      return null;
    }

    if (eventHitsIgnoredControl(event.target)) {
      return null;
    }

    const path = typeof event.composedPath === "function" ? event.composedPath() : [];

    let root = null;
    let directVideo = null;

    for (const node of path) {
      if (!(node instanceof Element)) {
        continue;
      }

      if (!root) {
        root = findPlayerRootFromElement(node);
      }

      if (!directVideo && node instanceof HTMLVideoElement) {
        directVideo = node;
      }

      if (root && directVideo) {
        break;
      }
    }

    let video = directVideo;
    if (!video && root) {
      video = findVideoInRoot(root, event.clientX, event.clientY);
    }

    if (!video) {
      video = findBestVideoNearPoint(event.clientX, event.clientY, true);
      if (!video) {
        return null;
      }
      root = root || findPlayerRootFromElement(video) || video;
    }

    const videoRect = video.getBoundingClientRect();
    const onVideo = pointInRect(event.clientX, event.clientY, videoRect);

    if (!onVideo) {
      const rootRect = root ? root.getBoundingClientRect() : null;
      if (!rootRect || !pointInRect(event.clientX, event.clientY, rootRect)) {
        return null;
      }
    }

    return { root, video };
  }

  function clearHoldTimer() {
    if (holdTimer !== null) {
      clearTimeout(holdTimer);
      holdTimer = null;
    }
  }

  function disconnectRootObserver() {
    if (rootObserver) {
      rootObserver.disconnect();
      rootObserver = null;
    }
  }

  function releasePointerCapture() {
    if (!activeCaptureElement || activePointerId === null) {
      return;
    }

    try {
      if (
        typeof activeCaptureElement.hasPointerCapture === "function" &&
        activeCaptureElement.hasPointerCapture(activePointerId)
      ) {
        activeCaptureElement.releasePointerCapture(activePointerId);
      }
    } catch (_err) {
      // no-op
    }

    activeCaptureElement = null;
  }

  function attachRootObserver(root) {
    disconnectRootObserver();

    if (!(root instanceof Element)) {
      return;
    }

    rootObserver = new MutationObserver(() => {
      if (activePointerId === null) {
        return;
      }

      if (activeVideo && activeVideo.isConnected) {
        return;
      }

      const replacement = findVideoInRoot(root, pointerX, pointerY);
      if (!replacement) {
        endInteraction(false);
        return;
      }

      activeVideo = replacement;
      if (armed) {
        applyBoostRate();
      }
    });

    rootObserver.observe(root, { childList: true, subtree: true });
  }

  function applyBoostRate() {
    if (!activeVideo || !activeVideo.isConnected) {
      return;
    }

    if (activeVideo.playbackRate !== BOOST_RATE) {
      activeVideo.playbackRate = BOOST_RATE;
    }
  }

  function beginInteraction(context, event) {
    activePointerId = event.pointerId;
    activeVideo = context.video;
    activeRoot = context.root;
    pointerX = event.clientX;
    pointerY = event.clientY;
    armed = false;

    attachRootObserver(activeRoot);
    clearHoldTimer();

    holdTimer = window.setTimeout(() => {
      if (activePointerId !== event.pointerId || !activeVideo || !activeVideo.isConnected) {
        return;
      }

      previousRate = activeVideo.playbackRate;
      armed = true;
      applyBoostRate();
    }, HOLD_DELAY_MS);

    const captureCandidate =
      (context.root instanceof Element && context.root) ||
      (event.target instanceof Element && event.target) ||
      context.video;

    try {
      if (captureCandidate && typeof captureCandidate.setPointerCapture === "function") {
        captureCandidate.setPointerCapture(event.pointerId);
        activeCaptureElement = captureCandidate;
      }
    } catch (_err) {
      activeCaptureElement = null;
    }
  }

  function resetState() {
    clearHoldTimer();
    disconnectRootObserver();
    releasePointerCapture();

    activePointerId = null;
    activeVideo = null;
    activeRoot = null;
    pointerX = 0;
    pointerY = 0;
    previousRate = 1;
    armed = false;
  }

  function endInteraction(allowClickSuppression) {
    const shouldSuppressClick = allowClickSuppression && armed;

    if (armed && activeVideo && activeVideo.isConnected) {
      activeVideo.playbackRate = previousRate;
    }

    if (shouldSuppressClick) {
      suppressClickUntil = nowMs() + SUPPRESS_CLICK_WINDOW_MS;
      suppressClickRoot = activeRoot instanceof Element && activeRoot.isConnected ? activeRoot : null;
    }

    resetState();
  }

  function isClickInsideSuppressedRegion(target) {
    if (!(target instanceof Element)) {
      return false;
    }

    if (suppressClickRoot && suppressClickRoot.isConnected) {
      return suppressClickRoot.contains(target);
    }

    if (target.closest("video")) {
      return true;
    }

    for (const selector of site.playerRootSelectors) {
      if (target.closest(selector)) {
        return true;
      }
    }

    return false;
  }

  function onPointerDown(event) {
    if (activePointerId !== null) {
      return;
    }

    if (!event.isPrimary || event.button !== 0) {
      return;
    }

    const context = resolvePressContext(event);
    if (!context) {
      return;
    }

    beginInteraction(context, event);
  }

  function onPointerMove(event) {
    if (event.pointerId !== activePointerId) {
      return;
    }

    pointerX = event.clientX;
    pointerY = event.clientY;
  }

  function onPointerEnd(event) {
    if (event.pointerId !== activePointerId) {
      return;
    }

    endInteraction(true);
  }

  function onClickCapture(event) {
    if (nowMs() > suppressClickUntil) {
      return;
    }

    if (!isClickInsideSuppressedRegion(event.target)) {
      return;
    }

    suppressClickUntil = 0;
    suppressClickRoot = null;

    event.preventDefault();
    event.stopImmediatePropagation();
  }

  function onVisibilityChange() {
    if (document.hidden && activePointerId !== null) {
      endInteraction(false);
    }
  }

  function onWindowBlur() {
    if (activePointerId !== null) {
      endInteraction(false);
    }
  }

  function onRateChange(event) {
    if (!armed || !activeVideo || event.target !== activeVideo) {
      return;
    }

    applyBoostRate();
  }

  document.addEventListener("pointerdown", onPointerDown, true);
  document.addEventListener("pointermove", onPointerMove, true);
  document.addEventListener("pointerup", onPointerEnd, true);
  document.addEventListener("pointercancel", onPointerEnd, true);
  document.addEventListener("click", onClickCapture, true);
  document.addEventListener("ratechange", onRateChange, true);

  document.addEventListener("visibilitychange", onVisibilityChange, true);
  window.addEventListener("blur", onWindowBlur, true);
  window.addEventListener("pagehide", onWindowBlur, true);
})();
