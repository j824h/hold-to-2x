(() => {
  "use strict";

  // YouTube player 8ab5c328: Pb (hold), R_ (cleanup), Wba (per-press click flag).
  const HOLD_DELAY_MS = 500;
  const BOOST_RATE = 2.0;
  const MOVE_CANCEL_DISTANCE_PX = 10;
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

  let holdTimer = null;
  let activeVideo = null;
  let activeRoot = null;
  let rootObserver = null;
  let trackingMouse = false;
  let lastMouseX = 0;
  let lastMouseY = 0;
  let pointerX = 0;
  let pointerY = 0;

  let armed = false;
  let previousRate = 1;
  let previouslyPaused = false;

  let mousePress = null;
  let keyboardState = null;
  let spacePress = null;
  let overlayEl = null;
  let overlayRaf = 0;
  let overlayVisible = false;
  let overlayHost = null;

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

        .tving-hold2x-active .cjp__ui-control:not(.cjp__ui-control-bg),
        .tving-hold2x-active .cjp__ui-top-con,
        .tving-hold2x-active .cjp__ui-bottom-con,
        .tving-hold2x-active .cjp__ui-bigplay {
          visibility: hidden !important;
          opacity: 0 !important;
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

    return { root: root?.closest(".cjp-wrap") || root, video };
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

  function attachRootObserver(root) {
    disconnectRootObserver();

    if (!(root instanceof Element)) {
      return;
    }

    rootObserver = new MutationObserver(() => {
      if (!activeVideo) {
        return;
      }

      if (activeVideo && activeVideo.isConnected) {
        onEligibilityChange();
        return;
      }

      const replacement = findVideoInRoot(root, pointerX, pointerY);
      if (!replacement) {
        endInteraction();
        return;
      }

      activeVideo = replacement;
      if (!isEligible(activeVideo)) {
        endInteraction();
      } else if (armed) {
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

  function isEligible(video) {
    return video && video.isConnected && isVisibleElement(video) && !document.hidden &&
      !video.ended && !video.error && video.duration !== Infinity &&
      document.pictureInPictureElement !== video;
  }

  function playVideo(video) {
    const result = video.play();
    if (result && typeof result.catch === "function") {
      result.catch(() => {});
    }
  }

  function prepareInteraction(context) {
    if (!activeVideo) {
      activeVideo = context.video;
      activeRoot = context.root;
      attachRootObserver(activeRoot);
    }
  }

  function activateBoost() {
    holdTimer = null;
    if (!isEligible(activeVideo)) {
      endInteraction();
      return;
    }

    armed = true;
    previousRate = activeVideo.playbackRate;
    previouslyPaused = activeVideo.paused;
    applyBoostRate();
    showBoostOverlay();
    activeRoot?.classList.add("tving-hold2x-active");
    playVideo(activeVideo);
    if (mousePress) mousePress.suppressClick = true;
    if (keyboardState) keyboardState.suppressKeyUp = true;
  }

  function startHoldTimer() {
    // YouTube's g.hq starts the shared mouse/Space timer only if it is idle.
    if (!armed && holdTimer === null) {
      holdTimer = window.setTimeout(activateBoost, HOLD_DELAY_MS);
    }
  }

  function resetState() {
    clearHoldTimer();
    disconnectRootObserver();
    hideBoostOverlay();

    activeVideo = null;
    activeRoot = null;
    trackingMouse = false;
    lastMouseX = 0;
    lastMouseY = 0;
    pointerX = 0;
    pointerY = 0;
    previousRate = 1;
    previouslyPaused = false;
    armed = false;
  }

  function endInteraction() {
    if (armed && activeVideo && activeVideo.isConnected) {
      activeVideo.playbackRate = previousRate;
      activeRoot?.classList.remove("tving-hold2x-active");
      activeRoot?.classList.remove("uihide");
      if (previouslyPaused) activeVideo.pause();
    }

    activeRoot?.classList.remove("tving-hold2x-active");
    resetState();
  }

  function onMouseDown(event) {
    const root = findPlayerRootFromElement(event.target);
    if (root) {
      // Like Wba: every player mousedown resets the flag, including controls/right-clicks.
      mousePress = { root: root.closest(".cjp-wrap") || root, suppressClick: false };
    }

    if (typeof event.button === "number" && event.button !== 0) {
      return;
    }

    const context = resolvePressContext(event);
    if (!context || !isEligible(context.video)) {
      return;
    }

    mousePress = { root: context.root, suppressClick: false };
    prepareInteraction(context);
    trackingMouse = true;
    pointerX = event.clientX;
    pointerY = event.clientY;
    lastMouseX = event.pageX;
    lastMouseY = event.pageY;
    startHoldTimer();
  }

  function onMouseMove(event) {
    if (!trackingMouse || armed) {
      return;
    }

    // Pb.S compares consecutive positions, not distance from the original press.
    const dx = event.pageX - lastMouseX;
    const dy = event.pageY - lastMouseY;
    if (!(Math.sqrt(dx * dx + dy * dy) < MOVE_CANCEL_DISTANCE_PX)) {
      endInteraction();
      return;
    }
    lastMouseX = event.pageX;
    lastMouseY = event.pageY;
    pointerX = event.clientX;
    pointerY = event.clientY;
  }

  function onMouseUp() {
    if (trackingMouse) {
      endInteraction();
    }
  }

  function onDragStart(event) {
    if (trackingMouse) event.preventDefault();
  }

  function onClickCapture(event) {
    // Keyboard activation has no mouse click count and starts no new mousedown.
    if (event.detail === 0 || !mousePress?.suppressClick || !(event.target instanceof Element) ||
        !mousePress.root?.contains(event.target)) {
      return;
    }

    event.preventDefault();
    event.stopImmediatePropagation();
  }

  function resolveKeyboardContext(event) {
    if (eventHitsIgnoredControl(event.target)) return null;
    const root = findPlayerRootFromElement(event.target);
    const video = (root && findVideoInRoot(root, 0, 0)) ||
      bestVideo(Array.from(document.querySelectorAll("video")), 0, 0, false);
    if (!isEligible(video)) return null;
    const playerRoot = root || findPlayerRootFromElement(video) || video;
    return { root: playerRoot.closest(".cjp-wrap") || playerRoot, video };
  }

  function isSpaceKey(event) {
    return event.code === "Space" || event.keyCode === 32;
  }

  function onKeyDown(event) {
    const space = isSpaceKey(event);
    if (space && !event.repeat) spacePress = null;
    if (!event.repeat && keyboardState) keyboardState.suppressKeyUp = false;
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
    // After Tab, a repeated Space must not start a press on the newly focused button.
    const context = space && event.repeat ? spacePress : resolveKeyboardContext(event);
    if (!context) return;
    keyboardState = keyboardState || { suppressKeyUp: false };
    if (!space) return;

    event.preventDefault();
    event.stopImmediatePropagation();
    if (!event.repeat) spacePress = context;
    if (event.repeat || armed) return;
    prepareInteraction(context);
    startHoldTimer();
  }

  function onKeyUp(event) {
    const context = isSpaceKey(event) ? spacePress : null;
    const onControl = eventHitsIgnoredControl(event.target);
    if (onControl && !context) return;
    // OfV cleans up on every global keyup, not only Space.
    if (activeVideo) endInteraction();
    if (!context) return;

    spacePress = null;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (!onControl && !keyboardState?.suppressKeyUp && isEligible(context.video)) {
      if (context.video.paused) playVideo(context.video);
      else context.video.pause();
    }
  }

  function onEligibilityChange() {
    if (activeVideo && !isEligible(activeVideo)) {
      endInteraction();
    }
  }

  document.addEventListener("mousedown", onMouseDown, true);
  document.addEventListener("mousemove", onMouseMove, true);
  document.addEventListener("mouseup", onMouseUp, true);
  document.addEventListener("dragstart", onDragStart, true);
  document.addEventListener("click", onClickCapture, true);
  document.addEventListener("keydown", onKeyDown, true);
  document.addEventListener("keyup", onKeyUp, true);
  document.addEventListener("visibilitychange", onEligibilityChange, true);
  document.addEventListener("enterpictureinpicture", onEligibilityChange, true);
  document.addEventListener("ended", onEligibilityChange, true);
  document.addEventListener("error", onEligibilityChange, true);
  document.addEventListener("loadedmetadata", onEligibilityChange, true);
})();
