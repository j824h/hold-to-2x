"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");

const repository = path.resolve(__dirname, "..");
const target = process.argv[2] || "all";

function render(source, output, width, height) {
  fs.mkdirSync(path.dirname(output), { recursive: true });
  execFileSync("rsvg-convert", ["--width", String(width), "--height", String(height),
    "--output", output, source], { stdio: "pipe" });
  console.log(output);
}

if (!["icons", "promo", "all"].includes(target) || process.argv.length > 3) {
  console.error("Usage: node scripts/render-artwork.cjs [icons|promo|all]");
  process.exitCode = 1;
} else {
  try {
    if (target === "icons" || target === "all") {
      for (const size of [16, 32, 48, 128]) {
        render(path.join(repository, "assets/icon.svg"),
          path.join(repository, "chrome-extension/icons", `icon-${size}.png`), size, size);
      }
    }
    if (target === "promo" || target === "all") {
      render(path.join(repository, "assets/store/promo-small.svg"),
        path.join(repository, "assets/store/promo-small.png"), 440, 280);
    }
  } catch (error) {
    console.error(`Artwork export failed: ${error.message}. Requires rsvg-convert (librsvg).`);
    process.exitCode = 1;
  }
}
