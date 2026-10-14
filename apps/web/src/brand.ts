// The brand in one place: the name, the theme colour and which file in `public/brand/` plays which role. To swap the logo,
// drop the new SVGs into `public/brand/`, change the file names here and in `index.html` / `manifest.webmanifest` (the
// brand test fails until all three agree), then re-render the two PNG icons from the small mark:
//   ffmpeg -i public/brand/<mark>.svg -vf "scale=512:512:flags=lanczos" -frames:v 1 public/brand/icon-512.png   (and 192)
export const APP_NAME = "Fractal Creation Studio";
export const THEME_COLOUR = "#0d0716";
const dir = "/brand/";
/** Role to file. Roles never change; the files behind them do. */
export const BRAND = {
  /** The header wordmark (desk title bar): the horizontal lockup, vortex beside the name (t9 is square, for splash or social). */
  wordmark: `${dir}t10-wordmark-horizontal.svg`,
  /** The large emblem (About). */
  emblem: `${dir}t1-neon-vortex.svg`,
  /** The small mark for dark and light browser chrome (favicon). */
  faviconDark: `${dir}t7-solid-favicon-dark.svg`,
  faviconLight: `${dir}t8-solid-favicon-light.svg`,
  /** The PWA icons, rendered from the small mark. */
  icon192: `${dir}icon-192.png`,
  icon512: `${dir}icon-512.png`,
} as const;
export type BrandRole = keyof typeof BRAND;
