"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");

const repository = path.resolve(__dirname, "..");
const target = process.argv[2] || "icons";
if (target !== "icons" || process.argv.length > 3) {
  console.error("Usage: node scripts/render-artwork.cjs [icons]");
  process.exitCode = 1;
} else {
  try {
    const directory = path.join(repository, "chrome-extension/icons");
    fs.mkdirSync(directory, { recursive: true });
    for (const size of [16, 32, 48, 128]) {
      const output = path.join(directory, `icon-${size}.png`);
      execFileSync("rsvg-convert", ["--width", String(size), "--height", String(size),
        "--output", output, path.join(repository, "assets/icon.svg")], { stdio: "pipe" });
      console.log(output);
    }
  } catch (error) {
    console.error(`Artwork export failed: ${error.message}. Requires rsvg-convert (librsvg).`);
    process.exitCode = 1;
  }
}
