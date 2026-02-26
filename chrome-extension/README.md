# Hold to 2x

Manifest V3 extension for temporary playback boost on TVING:

- Hold pointer down on player video: 2.0x
- Release: restore previous speed
- Supports TVING pages with the web player

## Disclosure

Vibe-coded (AI-assisted). It works for me on my setup.

## Behavior details

- Long-press threshold: `280ms`
- Shows a TVING-style `2x` badge while hold boost is active
- Badge renders correctly in fullscreen
- Badge position is near the top-center of the video (YouTube-like placement)
- Suppresses the post-long-press click (capture phase) so release does not toggle play/pause
- Ignores control UI targets (`button`, slider/controls layers, etc.)
- Uses pointer capture and handles `pointercancel`, `blur`, and `visibilitychange`
- Chooses the active video by visibility + area + pointer proximity heuristic (for multi-video pages)

## Tunables

In `content.js`:

- `HOLD_DELAY_MS`
- `BOOST_RATE`
- `SUPPRESS_CLICK_WINDOW_MS`
