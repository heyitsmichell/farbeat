# Delight art (PLACEHOLDERS)

These 24 sky images (`sky/sky-{dawn|day|dusk|night}-{clear|cloudy|rain|snow|storm|fog}.png`) and 21 plane-position
images (`plane/plane-00.png` .. `plane-20.png`, 5% steps) are **generated placeholders** from
`scripts/gen-delight-assets.mjs` (original shapes and gradients, no third-party art).

**Final Ember & Dusk line-art is TBD.** Replace the files in place, keeping the names: the names are the contract used by
`skyAsset()` and `planeAsset()` in `src/lib/delight/`. Until the art ships, the widgets render a phase tint plus a text plane
track, and the app screens use the tint in `SkyHeader`. Wiring the PNGs into the widget runtimes (`widgetsDirectory`,
doc 02 §9.0) is not verified yet.
