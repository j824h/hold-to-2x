# Hold to 2x

Hold for 2x. Release to return.

A Chrome extension for temporarily speeding up video without changing your usual
playback speed. The goal is one consistent gesture across video sites. TVING is the
first supported player; version `0.1.0` runs only on TVING.

**Vibe-coded (AI-assisted). It works for me on my setup.**

## Use

- Hold the left mouse button on the video, or hold Space, for `500ms` to play at 2x.
- Release to restore the speed and playing/paused state saved when the boost began.
- A paused video plays temporarily during the boost, then pauses again on release.
- Short mouse clicks keep the player's normal behavior. A short Space press toggles
  play/pause on release.
- A `2x` badge appears near the top-center of the video, including in fullscreen.
- Buttons, sliders, and text fields are excluded from hold gestures.

## Supported Players

| Player | Current support |
| --- | --- |
| TVING web player | Desktop Chrome; on-demand video; windowed and fullscreen |
| Other sites | Not supported by this version |

Live video, ended videos, and picture-in-picture are excluded. Desktop mouse and
keyboard are the supported inputs; touch and pen have not been validated.

The automated checks cover the gesture logic and a local player fixture, not every
interaction with the live TVING service. TVING may change its player independently.

## Install Locally

This project is not yet published to the Chrome Web Store.

1. Download this repository using GitHub's **Code > Download ZIP**, then extract it,
   or clone the repository.
2. Open `chrome://extensions` in Chrome and enable **Developer mode**.
3. Select **Load unpacked** and choose the `chrome-extension` folder, not the
   repository root.
4. Open or refresh a TVING page with an on-demand video, then try a hold on the video.

Use your own authorized access to TVING. The extension does not provide an account,
subscription, downloading, or access to restricted content.

After updating the files, reload the extension on `chrome://extensions` and refresh
the TVING tab. For a downloaded release ZIP, extract it and load the folder containing
`manifest.json` instead.

## Project Direction

The product is not intended to stay TVING-only. New players should get the same
gesture with site-specific handling for their controls and fullscreen behavior.
Sites with a good native hold do not need an automatic override; replacing a clunky
native implementation should be a deliberate choice.

Additional sites will be listed as supported only after their actual players have
been tested. Suggest a player or report a problem through
[GitHub Issues](https://github.com/j824h/hold-to-2x/issues).

## Development

The extension needs no build step. For development, use Node.js 20 or newer with
npm, `zip`, and `unzip`. Run the gesture and packaging tests from the repository root.

```sh
npm test
```

For the packaged extension smoke test, install the locked Playwright dependency
and have Chrome and `ffmpeg` available.

```sh
npm ci
npm run test:browser
```

See [implementation notes and browser tests](chrome-extension/README.md) for
browser setup, the optional reference comparison, and test coverage.

To build a minimal release ZIP and its checksum, see [release packaging](docs/packaging.md).

For bug reports, include the Chrome and extension versions, windowed/fullscreen mode,
whether the video was playing or paused, and the steps to reproduce. Do not post
passwords, cookies, account details, or private DOM captures.

## Privacy

The extension processes player state and mouse/keyboard events locally to recognize
holds and restore playback. It has no analytics, persistent storage, or its own network
requests. See the [privacy policy](PRIVACY.md) for details.

## License

[MIT](LICENSE). Copyright (c) 2026 Junghyeon Park.

The icon uses Bootstrap Icons' standard fast-forward symbol. See
[third-party artwork notices](THIRD_PARTY_NOTICES.md).
