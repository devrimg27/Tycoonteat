# Art guide

Every image in the web client is a placeholder that real art replaces by swapping files only.
This page lists what exists, the sizes and the names the code looks for.

## City sprites (Şehrim, PixiJS)

The isometric city view draws everything from **one sprite atlas**:

| File                                  | What                                                         |
| ------------------------------------- | ------------------------------------------------------------ |
| `apps/web/public/art/city/atlas.png`  | All city sprites packed in one image, drawn at **2×**        |
| `apps/web/public/art/city/atlas.json` | PixiJS spritesheet (TexturePacker "JSON Hash" format) for it |

To replace the art, export a new `atlas.png` + `atlas.json` with **the same frame names**, sizes
and anchors as below, and keep `"meta": { "scale": "2" }` if the image is drawn at 2× (use `"1"`
for a 1× image). No code changes are needed. Any packer that writes PixiJS / TexturePacker JSON
works; frames may be trimmed or rotated if the JSON says so.

The placeholder atlas is generated from vector shapes by `apps/web/scripts/build-atlas.ts`
(`cd apps/web && node scripts/build-atlas.ts`). It renders through the pre-installed Chromium.

### Projection

- 2:1 isometric. A ground tile is a diamond **128 × 64** (logical pixels, i.e. 256 × 128 in a 2×
  atlas). Grid axis `gx` runs towards the bottom right, `gy` towards the bottom left; the tile
  centre is at `x = (gx − gy) · 64`, `y = (gx + gy) · 32`.
- A building footprint is a diamond **96 × 48** centred on its tile.
- One floor is **22** pixels high. Buildings are stacks of floor sprites, `22` pixels apart.
- Light comes from the left: left faces are the light ones, right faces the shaded ones.
- Wall sprites are drawn near white so the code can tint them by quality (economy beige,
  standard white, premium light blue, luxury gold). Windows stay dark so the tint barely shows
  on them.

### Frames

Sizes are logical pixels (the 2× atlas holds them at double size). The anchor is the point that
the code places on the tile centre (for floors: the centre of the floor's bottom diamond); the
JSON stores it as a fraction of the frame (`"anchor": { "x": …, "y": … }`).

| Frame             | Size     | Anchor (px) | Drawn                                                                 |
| ----------------- | -------- | ----------- | --------------------------------------------------------------------- |
| `tile-grass`      | 128 × 64 | 64, 32      | Park / empty ground tile                                              |
| `tile-road-x`     | 128 × 64 | 64, 32      | Road along the `gx` axis (curbs on the two parallel edges)            |
| `tile-road-y`     | 128 × 64 | 64, 32      | Road along the `gy` axis                                              |
| `tile-road-cross` | 128 × 64 | 64, 32      | Crossing                                                              |
| `lot-empty`       | 128 × 64 | 64, 32      | The player's empty plot (fenced dirt)                                 |
| `lot-site`        | 128 × 64 | 64, 32      | Ground of an active building site                                     |
| `lot-plaza`       | 128 × 64 | 64, 32      | Paved ground around a finished building                               |
| `tile-select`     | 128 × 64 | 64, 32      | Highlight of the tapped lot (drawn above the ground, below buildings) |
| `site-foundation` | 104 × 66 | 52, 30      | Foundation slab with rebar (foundation phase)                         |
| `frame-floor`     | 96 × 86  | 48, 61      | One bare concrete frame floor (structure phase, floors above walls)   |
| `building-ground` | 96 × 72  | 48, 47      | Ground floor with shop windows and door                               |
| `building-floor`  | 96 × 72  | 48, 47      | Upper floor with windows                                              |
| `building-roof`   | 96 × 66  | 48, 40      | Roof (parapet, water tank), placed on top of the last floor           |
| `crane-mast`      | 22 × 222 | 11, 220     | Tower crane mast, standing at the back corner of a site               |
| `crane-jib`       | 160 × 56 | 44, 8       | Crane jib; the anchor is the slewing point on top of the mast         |
| `tree`            | 30 × 42  | 15, 38      | Tree (anchor at the trunk's foot); two per park tile                  |

Neighbourhood and life (visual pass before Part 12): the rest of the district around the
player's lots, rival towers, plots for sale, traffic and small effects.

| Frame           | Size     | Anchor (px) | Drawn                                                             |
| --------------- | -------- | ----------- | ----------------------------------------------------------------- |
| `tile-yard`     | 128 × 64 | 64, 32      | Garden ground of a house                                          |
| `tile-parking`  | 128 × 64 | 64, 32      | Open car park (parked cars are drawn on it)                       |
| `lot-sale`      | 128 × 64 | 64, 32      | A plot for sale on the market (fenced, with a sign on top)        |
| `sale-sign`     | 38 × 42  | 19, 40      | "SATILIK" sign on a for-sale plot                                 |
| `house-body`    | 76 × 74  | 38, 55      | Two-storey house, tinted per variant                              |
| `house-roof`    | 80 × 52  | 40, 32      | Hip roof on `house-body`                                          |
| `shop-floor`    | 96 × 72  | 48, 47      | Shop ground floor (shops and apartment blocks)                    |
| `balcony-floor` | 96 × 72  | 48, 47      | Apartment floor with balconies                                    |
| `glass-floor`   | 96 × 72  | 48, 47      | Curtain-wall floor of a rival holding's tower                     |
| `flag`          | 20 × 34  | 2, 32       | Flag on a rival tower's roof, tinted with the rival's colour      |
| `car-x`         | 30 × 26  | 15, 15      | Car driving along `gx` (tinted; mirrored for the other direction) |
| `car-y`         | 30 × 26  | 15, 15      | Car driving along `gy`                                            |
| `bus-x`         | 60 × 50  | 30, 34      | Bus along `gx`                                                    |
| `bus-y`         | 60 × 50  | 30, 34      | Bus along `gy`                                                    |
| `bush`          | 22 × 16  | 11, 12      | Bush on grass tiles without a tree                                |
| `lamp`          | 12 × 40  | 6, 38       | Street lamp                                                       |
| `puff`          | 28 × 20  | 14, 10      | Dust puff over an active site                                     |
| `coin`          | 22 × 22  | 11, 11      | Gold coin rising over a building that earns rent                  |
| `spark`         | 14 × 14  | 7, 7        | Spark when a construction finishes                                |

The sky over the Bosphorus behind the district is one SVG, `apps/web/src/assets/city/backdrop.svg`
(1600 × 420, shore line at the bottom). The Pixi scene draws it as a tiling sprite, with a flat
sky fill above it. Its bottom is pinned to the district's far corner, so it zooms with the camera
and pans with a 0.6 parallax. Below 0.45 zoom it stops shrinking. Keep the `width` and `height`
attributes on the SVG root: without them the browser loads it at its default size of 300 × 150,
and the band repeats.

### How a lot is drawn

| Stage       | Ground      | On top                                                                                 |
| ----------- | ----------- | -------------------------------------------------------------------------------------- |
| Empty plot  | `lot-empty` | nothing                                                                                |
| Foundation  | `lot-site`  | `site-foundation` + crane                                                              |
| Structure   | `lot-site`  | `frame-floor` × floors built so far + crane                                            |
| Finishing   | `lot-site`  | `building-ground` / `building-floor` up to the walls done, `frame-floor` above + crane |
| Landscaping | `lot-site`  | full building + `building-roof` + crane                                                |
| Finished    | `lot-plaza` | full building + `building-roof`                                                        |

Floors drawn = the project's gross area over 40 % of the plot, at most the zoning limit and at
most 14. The jib slews by scaling `crane-jib` horizontally between −1 and 1; it is drawn in a
layer above the city, so it may pass in front of a tall building standing in front of its crane.

## App icons and splash screens

The Android and iOS icons, adaptive-icon layers, splash screens and the status-bar notification
icon are drawn by `apps/web/scripts/build-icons.ts` (`pnpm --filter @tycoon/web app:icons`) into
the native projects at the platforms' own names and sizes:

- Android: `android/app/src/main/res/mipmap-*/ic_launcher*.png` (48 dp; adaptive foreground
  108 dp with the mark inside the middle 66 dp, background colour `#1A120C`),
  `drawable-{land,port}-*/splash.png`, `drawable-*/ic_stat_notify.png` (24 dp, white on clear).
- iOS: `ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png` (1024 × 1024, no
  transparency) and `Splash.imageset/splash-2732x2732*.png`.

Real art replaces these files with the same names and sizes.

## Other placeholder art

Icons, the container office and the Istanbul map are listed in
`apps/web/src/assets/placeholder/README.md`.
