# Artwork

The mark starts from Bootstrap Icons' standard `fast-forward-fill` symbol. Its path
geometry is unchanged. The only treatment is white fill on a charcoal rounded square,
with transparent outer padding and proportional scaling. There are no gradients,
shadows, service logos, or custom illustration details.

This is an AI-assisted symbolic layout using an existing default, not image-model
generation. Keep future changes equally simple rather than inventing elaborate branding.

## Files

- `icon.svg`: editable 128x128 source, with a 96x96 tile and 16px transparent padding.
- `../chrome-extension/icons/icon-16.png`, `icon-32.png`, `icon-48.png`, `icon-128.png`:
  exported extension icons. All sizes use the same source.
- `store/promo-small.svg` and `store/promo-small.png`: the same unmodified symbol,
  centered on a plain 440x280 promotional tile. No text or player screenshot is invented.
- `vendor/bootstrap-icons/`: original symbol and its original MIT license.

## Export

Requires Node.js and `rsvg-convert` from librsvg. No font, image model, or network access
is used during export. Run from the repository root:

```sh
node scripts/render-artwork.cjs icons
node scripts/render-artwork.cjs promo
```

With no argument, the command exports both sets. The store promotional tile is a
listing asset; it is not included in the extension runtime ZIP.

Check the smallest size at actual scale and inspect the icons on light and dark
backgrounds before committing a new export. These PNGs are intended source-controlled
release assets, unlike temporary release ZIPs.

## Attribution

[Bootstrap Icons: fast forward fill](https://icons.getbootstrap.com/icons/fast-forward-fill/),
source commit `6945b7006285d444cc17ff2e22c7691719229526`. See
[third-party notices](../THIRD_PARTY_NOTICES.md) for the full license. The package builder
includes those notices when shipping the icons.
