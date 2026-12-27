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
- If focus moves to a control during Space, releasing cancels the timer or restores playback. Repeats do not activate that control.
- Mouse and Space share one timer; repeated keydowns do not restart it
- Shows a TVING-style `2x` badge while hold boost is active
- Badge renders correctly in fullscreen
- Badge position is near the top-center of the video (YouTube-like placement)
- Hides TVING controls during the boost and shows them on release
- A per-press flag blocks mouse clicks after activation until the next player mousedown. Keyboard activation of controls still works.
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

The browser test needs Node.js 20 or newer, npm, `zip`, `unzip`, `ffmpeg` with VP9
encoding, and a recent desktop Chrome with support for `Extensions.loadUnpacked`.
On macOS it uses Google Chrome in `/Applications`. Set `CHROME_PATH` to override
the browser executable. On other platforms the default is Playwright's Chromium,
which you can install with `npx playwright install chromium` after `npm ci`.

```sh
npm ci
npm run test:browser
```

The test builds and extracts a release ZIP, then loads it in a temporary headless
profile with extension debugging enabled. Playwright intercepts the TVING URL
so the manifest matches. It serves a local player and a generated clip and blocks
other page requests. The test leaves your open tabs alone. The
[live TVING checks](../docs/store-listing.md#reviewer-test-instructions) remain separate.

## License

[MIT](../LICENSE). Copyright (c) 2026 Junghyeon Park.
