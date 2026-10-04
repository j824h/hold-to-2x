# 0.1.0 Release Checklist

This is release preparation, not authorization to push, tag, submit, or publish.
The first supported player is TVING; a broader product identity is not a claim that
other sites work in this build.

## Prepared Locally

- [x] MIT license and public installation/support README.
- [x] Version-specific privacy policy describing local player and input handling.
- [x] Manifest description matching the existing mouse and Space features.
- [x] Store listing text, site-access justification, and reviewer test instructions.
- [x] Allowlisted ZIP builder, checksum output, and packaging tests.

## Before A GitHub Pilot

- [ ] Run the gesture and packaging tests on the intended release commit.
- [ ] Run the isolated browser smoke test with Playwright, Chrome, and `ffmpeg`.
- [ ] Execute the live TVING checks in [the reviewer instructions](store-listing.md).
      Record the date, Chrome version, extension version, and result; do not substitute
      the local browser fixture for the live service.
- [ ] Confirm all intended tracked changes are committed, with one concern per commit.
      Keep `.gitignore`, `.DS_Store`, local captures, and generated artifacts out of history.
- [ ] Build the pilot ZIP using [the packaging guide](packaging.md), then load its
      extracted files in Chrome and repeat the live checks.
- [ ] Record the exact Git commit and ZIP SHA-256 checksum in the release notes.
- [ ] Obtain approval before pushing or creating the `v0.1.0` tag and GitHub release.

The initial GitHub release should be marked as a prerelease and explicitly say:
TVING-only support, desktop mouse/Space input, on-demand playback, no live/PiP support,
and no Chrome Web Store listing yet. Attach the ZIP and matching `.sha256` file.

## Before Store Submission

- [x] Start from a standard symbolic asset with minimal AI-assisted layout; retain its
      source/license. No image-model generation or elaborate custom tuning.
- [x] Add and inspect the extension PNGs and declare them in the manifest in a separate
      artwork commit. Include third-party notices in the package.
- [x] Create the small promotional image from the same default symbol.
- [ ] Capture a fresh, privacy-safe live-player screenshot.
- [ ] Build with `--store`, load the extracted package, and rerun the live-player checks.
- [ ] Publish the privacy policy to the public repository only after push approval,
      then verify its URL while signed out.
- [ ] Review the actual store privacy categories and certify them against this version.
- [ ] Complete developer account setup and arrange private reviewer access if needed.
- [ ] Obtain approval for an unlisted submission with deferred publishing.
- [ ] Obtain separate approval to publish after review and later to switch to Public.

Never replace an already published ZIP with different bytes under the same release
version. Every subsequent store upload needs a higher manifest version. Revisit site
support claims and privacy disclosures when adding players or changing data handling.
