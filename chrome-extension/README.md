# Hold to 2x (Chrome MV3)

Manifest V3 extension for temporary playback boost on TVING:
- Hold pointer down on player video: `2.0x`
- Release: restore previous speed
- Supports TVING pages with the web player

## Why this is store-friendly

- MV3 content-script implementation only
- No remote code, no eval
- Site-scoped host matches only (`tving.com`)
- No extra extension permissions required

## Install (unpacked)

1. Open `chrome://extensions`
2. Enable `Developer mode`
3. Click `Load unpacked`
4. Select this folder:
   - `/Users/j824h/Documents/tving2x/chrome-extension`

## Behavior details

- Long-press threshold: `280ms`
- Shows a centered TVING-style `2x` badge while hold boost is active
- Suppresses the post-long-press click (capture phase) so release does not toggle play/pause
- Ignores control UI targets (`button`, slider/controls layers, etc.)
- Uses pointer capture and handles `pointercancel`, `blur`, and `visibilitychange`
- Chooses the active video by visibility + area + pointer proximity heuristic (for multi-video pages)

## Tunables

In `content.js`:
- `HOLD_DELAY_MS`
- `BOOST_RATE`
- `SUPPRESS_CLICK_WINDOW_MS`

## Optional-host-permission model

If you want runtime host permission requests instead of static matches, move site hosts to
`optional_host_permissions` and inject via `chrome.scripting` from an extension UI.
