(() => {
  "use strict";

  const HOLD_DELAY_MS = 280;
  const BOOST_RATE = 2.0;
  const SUPPRESS_CLICK_WINDOW_MS = 500;
  const MIN_VISIBLE_VIDEO_AREA = 2000;
  const OVERLAY_TOP_OFFSET_PX = 20;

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
  let overlayEl = null;
  let overlayRaf = 0;
  let overlayVisible = false;
  let overlayHost = null;

  function nowMs() {
    return typeof performance !== "undefined" ? performance.now() : Date.now();
  }

  function ensureOverlay() {
    if (overlayEl) {
      return overlayEl;
    }

    const styleId = "tving-hold2x-overlay-style";
    if (!document.getElementById(styleId)) {
      const style = document.createElement("style");
      style.id = styleId;
      style.textContent = `
        #tving-hold2x-overlay {
          position: fixed;
          left: 0;
          top: 0;
          transform: translateX(-50%) scale(0.9);
          opacity: 0;
          pointer-events: none;
          z-index: 2147483646;
          transition: opacity 120ms ease, transform 140ms ease;
          will-change: transform, opacity;
        }

        #tving-hold2x-overlay.is-visible {
          opacity: 1;
          transform: translateX(-50%) scale(1);
        }

        #tving-hold2x-overlay .tving-hold2x-chip {
          display: inline-flex;
          align-items: center;
          gap: 0.5rem;
          padding: 0.7rem 0.95rem;
          border-radius: 999px;
          border: 1px solid rgba(255, 255, 255, 0.2);
          background: rgba(14, 14, 14, 0.82);
          box-shadow: 0 10px 28px rgba(0, 0, 0, 0.35);
          color: #fff;
          font-family: "Pretendard", "Apple SD Gothic Neo", "Noto Sans KR", sans-serif;
          font-weight: 700;
          letter-spacing: 0.02em;
          font-size: 1.1rem;
          line-height: 1;
        }

        #tving-hold2x-overlay .tving-hold2x-label {
          min-width: 1.85rem;
          text-align: center;
        }

        #tving-hold2x-overlay .tving-hold2x-icon {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          width: 1.25rem;
          height: 1.25rem;
          color: #ff153c;
        }

        #tving-hold2x-overlay .tving-hold2x-icon svg {
          width: 100%;
          height: 100%;
          display: block;
          fill: currentColor;
        }
      `;
      document.documentElement.appendChild(style);
    }

    overlayEl = document.createElement("div");
    overlayEl.id = "tving-hold2x-overlay";
    overlayEl.setAttribute("aria-hidden", "true");
    overlayEl.innerHTML = `
      <div class="tving-hold2x-chip">
        <span class="tving-hold2x-label">2x</span>
        <span class="tving-hold2x-icon">
          <svg viewBox="0 0 36 36" aria-hidden="true" focusable="false">
            <path d="M 10,24 18.5,18 10,12 V 24 z M 19,12 V 24 L 27.5,18 19,12 z"></path>
          </svg>
        </span>
      </div>
    `;
    document.documentElement.appendChild(overlayEl);
    overlayHost = document.documentElement;
    return overlayEl;
  }

  function getOverlayHost() {
    const fsEl = document.fullscreenElement;
    if (fsEl instanceof Element && activeVideo && fsEl.contains(activeVideo)) {
      return fsEl;
    }
    return document.documentElement;
  }

  function ensureOverlayHost() {
    if (!overlayEl) {
      return;
    }

    const nextHost = getOverlayHost();
    if (!nextHost || overlayHost === nextHost) {
      return;
    }

    nextHost.appendChild(overlayEl);
    overlayHost = nextHost;
  }

  function cancelOverlayRaf() {
    if (overlayRaf) {
      cancelAnimationFrame(overlayRaf);
      overlayRaf = 0;
    }
  }

  function updateOverlayPosition() {
    if (!overlayVisible || !overlayEl || !activeVideo || !activeVideo.isConnected) {
      cancelOverlayRaf();
      return;
    }

    ensureOverlayHost();
    const rect = activeVideo.getBoundingClientRect();
    overlayEl.style.left = `${rect.left + rect.width / 2}px`;
    overlayEl.style.top = `${rect.top + OVERLAY_TOP_OFFSET_PX}px`;
    overlayRaf = requestAnimationFrame(updateOverlayPosition);
  }

  function showBoostOverlay() {
    ensureOverlay();
    overlayVisible = true;
    overlayEl.classList.add("is-visible");
    cancelOverlayRaf();
    updateOverlayPosition();
  }

  function hideBoostOverlay() {
    overlayVisible = false;
    cancelOverlayRaf();
    if (overlayEl) {
      overlayEl.classList.remove("is-visible");
    }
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
      showBoostOverlay();

      // Capturing before the hold activates retargets ordinary play/pause clicks.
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
    }, HOLD_DELAY_MS);
  }

  function resetState() {
    clearHoldTimer();
    disconnectRootObserver();
    releasePointerCapture();
    hideBoostOverlay();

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

    // A new press must not inherit click suppression from an earlier hold.
    suppressClickUntil = 0;
    suppressClickRoot = null;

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

    endInteraction(event.type === "pointerup");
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
