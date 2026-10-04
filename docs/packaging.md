# Release Packaging

Run from the repository root. Requires Node.js and the `zip` command. Packaging tests
also require `unzip`; these commands are available by default on macOS and can be
installed on Linux. The script does not fetch dependencies, publish, or generate artwork.

## Build A Pilot ZIP

```sh
node --test tests/content.test.cjs tests/package-release.test.cjs
node scripts/package-release.cjs
```

The builder prints the absolute paths to `hold-to-2x-0.1.0.zip` and its SHA-256 checksum
file. The version comes from the manifest; the filename changes when the version does.
By default, outputs go in a new system temporary directory, not in the repository.

For an explicit output location:

```sh
node scripts/package-release.cjs --output-dir /tmp/hold-to-2x-release
```

Existing outputs are never overwritten. Choose a new directory for a later build.
Extract the ZIP and use Chrome's **Load unpacked** on the extracted directory.

## Package Contents

- `manifest.json` at the ZIP root.
- `content.js`, unchanged from the working files.
- `LICENSE` and `PRIVACY.md`.
- Only PNG icons explicitly declared in the manifest, when present.
- `THIRD_PARTY_NOTICES.md` whenever icons are included, to retain their source license.

The script stages an explicit file allowlist; it does not recursively zip the project.
Tests, READMEs, development tools, `.gitignore`, `.DS_Store`, local DOM captures, and
undeclared assets are excluded. New runtime entry points require an allowlist update.
Normalized timestamps and stripped extra metadata make repeated builds reproducible
with the same source bytes and ZIP tooling. No claim is made about byte-identical
archives across different ZIP implementations.

## Store ZIP Check

```sh
node scripts/package-release.cjs --store
```

Store mode additionally requires a declared `128x128` PNG icon. Declared icon headers
and dimensions are checked; this is not a substitute for visually inspecting the images.
The current icon-free pilot fails this check intentionally. A store ZIP check does not
verify your promotional images, screenshots, account, or listing disclosures.

Chrome requires the manifest at the ZIP root and accurate manifest metadata. See
[Prepare your extension](https://developer.chrome.com/docs/webstore/prepare) and
[Supplying images](https://developer.chrome.com/docs/webstore/images).

## Before An Actual Release

The builder packages current working files, not a remote branch or Git tag. Before
publishing, commit the intended changes, run the tests and live-player checks, rebuild,
and record the exact Git commit and ZIP checksum in the release notes. Keep local
captures and generated ZIPs out of commits. No push, tag, or publication is performed
by the builder.
