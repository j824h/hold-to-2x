"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const crypto = require("node:crypto");
const { execFileSync } = require("node:child_process");
const test = require("node:test");
const { buildPackage } = require("../scripts/package-release.cjs");

function fixture(t) {
  const repository = fs.mkdtempSync(path.join(os.tmpdir(), "hold-to-2x-package-test-"));
  t.after(() => fs.rmSync(repository, { recursive: true, force: true }));
  const extension = path.join(repository, "chrome-extension");
  fs.mkdirSync(extension);
  const manifest = {
    manifest_version: 3,
    name: "Hold to 2x",
    version: "0.1.0",
    description: "Hold to temporarily play video at 2x.",
    content_scripts: [{ matches: ["https://www.tving.com/*"], js: ["content.js"] }]
  };
  const saveManifest = () => fs.writeFileSync(path.join(extension, "manifest.json"), JSON.stringify(manifest));
  saveManifest();
  fs.writeFileSync(path.join(extension, "content.js"), "// Runtime fixture\n");
  fs.writeFileSync(path.join(repository, "LICENSE"), "MIT License\n");
  fs.writeFileSync(path.join(repository, "PRIVACY.md"), "Local player handling only.\n");
  fs.writeFileSync(path.join(repository, "THIRD_PARTY_NOTICES.md"), "Icon license fixture.\n");
  return { repository, extension, manifest, saveManifest };
}

function iconHeader(size) {
  // This fixture tests PNG metadata validation, not image decoding or artwork.
  const bytes = Buffer.alloc(33);
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]).copy(bytes);
  bytes.writeUInt32BE(13, 8);
  bytes.write("IHDR", 12);
  bytes.writeUInt32BE(size, 16);
  bytes.writeUInt32BE(size, 20);
  return bytes;
}

test("ZIP has the manifest at its root and only explicitly allowed files", (t) => {
  const f = fixture(t);
  for (const filename of [".gitignore", ".DS_Store", "README.md", "capture.html", "account.json"]) {
    fs.writeFileSync(path.join(f.extension, filename), "PRIVATE: never ship this\n");
  }
  fs.mkdirSync(path.join(f.extension, "dom-captures"));
  fs.writeFileSync(path.join(f.extension, "dom-captures", "page.html"), "PRIVATE");
  const result = buildPackage({ repository: f.repository, outputDirectory: path.join(f.repository, "output") });
  const names = execFileSync("unzip", ["-Z1", result.archivePath], { encoding: "utf8" }).trim().split("\n");
  assert.deepEqual(names, ["LICENSE", "PRIVACY.md", "content.js", "manifest.json"]);
  for (const filename of names) {
    const source = path.join(filename === "LICENSE" || filename === "PRIVACY.md" ? f.repository : f.extension, filename);
    assert.deepEqual(execFileSync("unzip", ["-p", result.archivePath, filename]), fs.readFileSync(source));
  }
  assert.equal(execFileSync("unzip", ["-t", result.archivePath], { encoding: "utf8" }).includes("No errors detected"), true);
  assert.equal(fs.readFileSync(result.checksumPath, "utf8"),
    `${crypto.createHash("sha256").update(fs.readFileSync(result.archivePath)).digest("hex")}  hold-to-2x-0.1.0.zip\n`);
});

test("same source bytes produce the same ZIP despite timestamps, timezone, and umask", (t) => {
  const f = fixture(t);
  const first = buildPackage({ repository: f.repository, outputDirectory: path.join(f.repository, "first") });
  fs.utimesSync(path.join(f.extension, "content.js"), new Date(), new Date());
  const originalTimezone = process.env.TZ;
  const originalUmask = process.umask();
  try {
    process.env.TZ = "Pacific/Honolulu";
    process.umask(0o077);
    const second = buildPackage({ repository: f.repository, outputDirectory: path.join(f.repository, "second") });
    assert.equal(first.sha256, second.sha256);
  } finally {
    if (originalTimezone === undefined) delete process.env.TZ;
    else process.env.TZ = originalTimezone;
    process.umask(originalUmask);
  }
});

test("existing release outputs are never overwritten or merged", (t) => {
  const f = fixture(t);
  const options = { repository: f.repository, outputDirectory: path.join(f.repository, "output") };
  const first = buildPackage(options);
  const original = fs.readFileSync(first.archivePath);
  assert.throws(() => buildPackage(options), /already exists/);
  assert.deepEqual(fs.readFileSync(first.archivePath), original);
});

test("missing legal files stop packaging", (t) => {
  const f = fixture(t);
  fs.unlinkSync(path.join(f.repository, "LICENSE"));
  assert.throws(() => buildPackage({ repository: f.repository }), /ENOENT/);
});

test("symlinked runtime files are rejected", (t) => {
  const f = fixture(t);
  fs.unlinkSync(path.join(f.extension, "content.js"));
  fs.symlinkSync(path.join(f.repository, "LICENSE"), path.join(f.extension, "content.js"));
  assert.throws(() => buildPackage({ repository: f.repository }), /symlink/);
});

test("new runtime entry points require an explicit allowlist update", (t) => {
  const f = fixture(t);
  f.manifest.background = { service_worker: "background.js" };
  f.saveManifest();
  assert.throws(() => buildPackage({ repository: f.repository }), /allowlist/);
});

test("invalid versions cannot become artifact paths", (t) => {
  const f = fixture(t);
  for (const version of [1, "../../capture", "01.0.0", "0.0.0", "65536.0.0", "1.2.3.4.5", "1.0-beta"]) {
    f.manifest.version = version;
    f.saveManifest();
    assert.throws(() => buildPackage({ repository: f.repository }), /version/);
  }
});

test("store mode stops when the icon is missing instead of generating artwork", (t) => {
  const f = fixture(t);
  assert.throws(() => buildPackage({ repository: f.repository, forStore: true }), /128x128 PNG/);
});

test("declared icon metadata is checked and only declared PNGs are packaged", (t) => {
  const f = fixture(t);
  fs.mkdirSync(path.join(f.extension, "icons"));
  fs.writeFileSync(path.join(f.extension, "icons", "icon-128.png"), iconHeader(128));
  fs.writeFileSync(path.join(f.extension, "icons", "unused.png"), "do not include");
  f.manifest.icons = { "128": "icons/icon-128.png" };
  f.saveManifest();
  const result = buildPackage({ repository: f.repository, forStore: true,
    outputDirectory: path.join(f.repository, "output") });
  assert.deepEqual(result.files, ["LICENSE", "PRIVACY.md", "THIRD_PARTY_NOTICES.md", "content.js", "icons/icon-128.png", "manifest.json"]);
  assert.deepEqual(execFileSync("unzip", ["-p", result.archivePath, "THIRD_PARTY_NOTICES.md"]),
    fs.readFileSync(path.join(f.repository, "THIRD_PARTY_NOTICES.md")));
});

test("declared icons cannot be shipped without their third-party notices", (t) => {
  const f = fixture(t);
  fs.mkdirSync(path.join(f.extension, "icons"));
  fs.writeFileSync(path.join(f.extension, "icons", "icon-128.png"), iconHeader(128));
  f.manifest.icons = { "128": "icons/icon-128.png" };
  f.saveManifest();
  fs.unlinkSync(path.join(f.repository, "THIRD_PARTY_NOTICES.md"));
  assert.throws(() => buildPackage({ repository: f.repository }), /THIRD_PARTY_NOTICES/);
});

test("icon paths cannot escape the icons directory", (t) => {
  const f = fixture(t);
  fs.mkdirSync(path.join(f.extension, "icons"));
  for (const filename of ["../private.png", "icons/../../private.png", "/private.png", "icons/nested/private.png", "icons/icon.svg"]) {
    f.manifest.icons = { "128": filename };
    f.saveManifest();
    assert.throws(() => buildPackage({ repository: f.repository }), /PNG files directly inside/);
  }
});

test("mismatched PNG dimensions are rejected", (t) => {
  const f = fixture(t);
  fs.mkdirSync(path.join(f.extension, "icons"));
  fs.writeFileSync(path.join(f.extension, "icons", "icon-128.png"), iconHeader(64));
  f.manifest.icons = { "128": "icons/icon-128.png" };
  f.saveManifest();
  assert.throws(() => buildPackage({ repository: f.repository }), /dimensions/);
});

test("symlinked icon directories are rejected", (t) => {
  const f = fixture(t);
  fs.mkdirSync(path.join(f.repository, "private-icons"));
  fs.symlinkSync(path.join(f.repository, "private-icons"), path.join(f.extension, "icons"));
  f.manifest.icons = { "128": "icons/icon-128.png" };
  f.saveManifest();
  assert.throws(() => buildPackage({ repository: f.repository }), /icons directory.*symlink/);
});
