# Flash design system — rides

One source, one consumer in this repo: the Expo app in `mobile/`. Nothing in a
screen should hold a colour, a font size, a radius or a spacing value that is
not in here. The orders app and the admin panel read the same `tokens.json`, so
the three surfaces cannot drift apart.

## Where it comes from

The palette is sampled from the logo he sent (`mobile/assets/images/logo.png`),
not approximated:

| Sampled | Hex | Used as |
|---|---|---|
| red | `#B0131A` | `primary` (the one action colour) |
| amber | `#FDBD03` | `accent` (highlight, badges, route line) |
| black | `#000000` | `background` |

## Files

- `design/tokens.json` — the source. Colours by role, the Rubik type scale with
  line heights measured for Arabic, spacing, radii, elevation, icon sizes and
  button sizes.
- `design/build-tokens.mjs` — generator. Writes `mobile/src/lib/tokens.js`. If
  an `admin/` folder ever sits beside this app, it also writes the panel's CSS
  variables from the same values.
- `design/build-swatches.mjs` — renders `design/swatches.html` from the same
  tokens, so the swatch page cannot show a colour the code does not have.

Run after any change:

```
node design/build-tokens.mjs
node design/build-swatches.mjs
```

## Type

Rubik, five real weight files, bundled in `mobile/assets/fonts` and loaded in
`mobile/src/app/_layout.js` before the first paint. Rubik carries Arabic and
Latin in one family, so numbers and Latin names stay in the same face. Line
heights are set at roughly 1.45x the size, which is what Arabic needs to avoid
clipping ascenders and descenders at our sizes.

| Token | Weight | Size / line |
|---|---|---|
| display | Bold | 28 / 40 |
| title | Bold | 22 / 32 |
| heading | SemiBold | 18 / 28 |
| subheading | SemiBold | 16 / 26 |
| body | Regular | 15 / 24 |
| bodyStrong | SemiBold | 15 / 24 |
| meta | Regular | 13 / 20 |
| caption | Regular | 11 / 18 |
| button | Bold | 15 / 22 |
| tab | Medium | 10 / 14 |
| micro | Medium | 11 / 16 |
| price | Bold | 20 / 30 |

`micro` is the floor for anything in a pill or a badge: nothing in the app is
drawn under 11px. `price` is the money step and nothing else — a fare, an
earning, a total. If a screen wants a number that is not money, it uses `title`.

## Roles, not hex values

`background`, `surface`, `surfaceRaised`, `surfaceSunken`, `border`,
`borderStrong`, `text`, `textMuted`, `textFaint`, `primary`, `primaryPressed`,
`primarySoft`, `onPrimary`, `accent`, `accentPressed`, `accentSoft`, `onAccent`,
`success`, `successSoft`, `warning`, `warningSoft`, `danger`, `dangerSoft`,
`overlay`, `overlaySoft`, `scrim`, `scrimStrong`, `mapCanvas`,
`successBorder`, `warningBorder`, `dangerBorder`, `glow`.

Three of those are not new colours but the same colour at a known transparency:
`overlaySoft` and `scrim`/`scrimStrong` are the black-and-surface veils over a
map or behind a sheet, and the three `*Border` roles are the status colours at
45%, used on the outline of a card that is carrying that status. They exist so a
screen never invents an rgba value of its own; `mapCanvas` is the light plate the
map tiles sit on, which is the one light surface in a black app.

A screen asks for a role through `mobile/src/lib/constants.js`, which keeps the
short names the screens were written against (`bg`, `card`, `raised`, `ink`,
`muted`, `faint`, `line`, `accent`, `orange`, `ok`, `warn`, `danger`) pointed at
token roles. When the brand moves, one value changes and every screen follows.

## Icons

One set: **Lucide** (`lucide-react-native`). Sizes come from the tokens:
`ICON.xs` 12, `sm` 16, `md` 20, `lg` 24, `xl` 32. Stroke width follows the size
so a big icon does not read as a heavy blob: 2.0 at 16 and below, 1.9 at 18-20,
1.75 at 24, 1.6 at 28 and up.

`mobile/src/components/Icon.js` is the only place an icon name is decided.
Screens ask for a name; that file maps it to the Lucide glyph, so a second set
cannot creep in. The rides screens use, beyond the shared names: `flash`,
`car-sport`, `navigate`, `viewport`, `megaphone`, `share-social`, `shield-check`,
`chatbubbles`, `ellipse`, `location`, `location-sharp`, `arrow-back`.

Adding an icon means adding its name to that map. Importing an icon component
directly in a screen is how two sets start.

## Rules

1. No hex value in a component. Import from the tokens. (The map's WebView HTML
   is the one exception, and it reads the same values.)
2. No font size outside the scale. If a screen needs a new size, add a step
   here, regenerate, then use it.
3. The tab bar, the drawer and every header keep the same shape in both apps:
   the drawer is where everything that is not a tab lives.
