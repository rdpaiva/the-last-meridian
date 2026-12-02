# Frontier artwork

`frontier-v1.png` is the first concept generated with the built-in ImageGen tool
on 2026-11-30, using the arena-card art direction in `../arena-cards/README.md`.
`frontier-v2.png` removes the unintended city spires and outpost structures from
the desert planet's mesa and canyon rim while preserving the rest of the 1832 × 859
composition pixel-for-pixel.
The source is preserved here; `client/public/map-art/frontier.webp` is the
1832 × 859 WebP conversion (quality 86) of `frontier-v2.png`. Labels, selection and
victory counts are HTML/CSS overlays; no numbers are baked into the image.

This is illustrative game geography. The desert planet is a proposed visual
landmark, not a promotion into canon. All sector markers stay on the known-space
side of the Last Meridian. Existing arena cards are reused in the detail panel.

## Generation prompt

Use case: stylized-concept. Create one ultra-wide cinematic illustrated frontier
chart background for the science-fiction game The Last Meridian, landscape about
21:9. This is a first art-direction concept for a selectable sector map, not a
gameplay screenshot or a finished UI. Unified sweeping composition seen from far
above an interstellar frontier, deliberately illustrative scale rather than
physically accurate distances. Five distinct separated landmark areas with dark
negative-space channels between them for future clickable labels: a sweeping
amber-lit asteroid belt left of center; a large dusty ochre desert planet with
eroded canyons in the lower-left quarter; layered violet nebula curtains upper
middle; a small graveyard of long broken industrial carrier wrecks lower middle;
a distant teal ion-storm region with a quiet dark central eye upper right but
still within the inhabited frontier. Grounded realistic science-fiction
illustration, cinematic natural rock and worn steel, restrained fine detail,
strong landmark silhouettes, rich dark navy and black with amber, violet and
teal accents. The upper-rightmost 20 percent transitions into the Last Meridian:
an ominous immense nearly featureless black void beyond the end of the starfield,
with only one tiny remote point of light deep within it. NO bright wall, no
portal, no glowing boundary laser, no black hole. All planets, nebulae, asteroids
and battle locations remain on the known-space side. Environment dominates;
structures extremely small. Calm grand strategic view, coherent atmospheric
depth, recognizable zones, not a collage of separate rectangular cards. Bottom
edge and dark areas around landmarks allow future interface overlays. No text,
no numbers, no borders, no UI, no hex grid, no logos or watermark. Match the
project's established cinematic arena-card art direction: rugged amber Belt,
violet Veil, turquoise storm Eye. Desert planet is a proposed visual landmark.

Conversion: `cwebp -q 86 art/frontier/frontier-v1.png -o client/public/map-art/frontier.webp`.
