# Sharp Flow brand assets

Sources for the icons and the link-preview image. Shapes and colours are
taken unchanged from the brand guidelines (v1, December 2026).

| Source | What it is |
|---|---|
| `src/fin-tile.svg` | Fin tile: gold `#F5B82E`, navy fin `#0A0E27`, corner radius 22% |
| `src/fin-square.svg` | Same tile with square corners, for icons the device rounds itself (iPhone) |
| `src/fin-maskable.svg` | Square tile with the fin at 80%, for Android's round mask |
| `src/lockup-on-navy.png` | Primary lockup as supplied |

`node scripts/brand/renderBrandAssets.mjs` writes the files under
`public/`. It is not part of the site build. It needs `@resvg/resvg-js`,
which the site does not depend on; point `BRAND_RENDER_MODULES` at a
`node_modules` folder that has it.

Do not redraw the fin. Do not stretch, rotate, recolour or add effects.
