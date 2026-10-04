# Hold to 2x

Implementation notes for the extension. See the [project README](../README.md) for
installation, current site support, and the broader product direction.

Manifest V3 extension for temporary playback boost on TVING:

- Hold the left mouse button on player video, or hold Space: 2.0x
- Release: restore the speed and paused state saved when the boost started
- Supports TVING pages with the web player

## Disclosure

Vibe-coded (AI-assisted). It works for me on my setup.

## Behavior details

- Long-press threshold: `500ms`, matching YouTube's desktop hold handler
- Before activation, movement of `10px` or more between consecutive mouse events cancels the hold
- Once activated, movement does not cancel the boost; mouse release anywhere in the document ends it
- A paused video plays temporarily during the hold and pauses again on release
- A short Space press toggles play/pause on key release; a boosted Space release does not toggle
- Mouse and Space share one timer; repeated keydowns do not restart it
- Shows a TVING-style `2x` badge while hold boost is active
- Badge renders correctly in fullscreen
- Badge position is near the top-center of the video (YouTube-like placement)
- Hides TVING controls during the boost and shows them on release
- A per-press flag blocks clicks after activation and resets on the next player mousedown, with no timed suppression window
- Ignores control UI targets (`button`, slider/controls layers, etc.)
- Uses mouse events and document-level release tracking, without pointer capture or a blur cancellation handler
- Cancels when the page becomes hidden or the video becomes ineligible (live, ended, error, or picture-in-picture)
- Does not repeatedly force the playback rate during a hold
- Chooses the active video by visibility + area + pointer proximity heuristic (for multi-video pages)

## Implementation reference

The gesture flow follows the desktop hold module in
[YouTube player `8ab5c328`](https://www.youtube.com/s/player/8ab5c328/player_ias.vflset/ko_KR/base.js),
retrieved on 2026-10-05. The reference methods are `Pb` (hold), `R_` (cleanup),
`OfV` (keyboard), and `Wba` / `h_Z` (per-press click handling).

The extension uses TVING's video element and control classes instead of YouTube's internal
player APIs. The existing TVING badge styling and fullscreen placement are preserved.
YouTube itself is not a supported extension site. No YouTube code is downloaded at runtime.

## Tests

From the repository root:

```sh
node --test tests/content.test.cjs
```

The optional differential test runs the actual reference methods with mock player APIs.
It compares 46 input sequences against the extension, including initially paused and
playing videos. It requires the exact reference build (SHA-256
`8c5b9689d3704f4a0d4473ceb4b2b1596df578cfa4088a2f51f8ab117af976bc`):

```sh
curl -fsSLo /tmp/youtube-hold-reference.js 'https://www.youtube.com/s/player/8ab5c328/player_ias.vflset/ko_KR/base.js'
YOUTUBE_PLAYER_SOURCE=/tmp/youtube-hold-reference.js node --test tests/content.test.cjs
```

The isolated browser smoke test requires Playwright, Chrome, and `ffmpeg`:

```sh
node tests/browser-smoke.cjs
```

It generates a local test clip and opens a separate headless browser. It does not use or
modify your open browser tabs. These tests verify the gesture implementation, not every
interaction with the live TVING service.

## License

[MIT](../LICENSE). Copyright (c) 2026 Junghyeon Park.
