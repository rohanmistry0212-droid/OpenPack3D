// All fonts are licensed under the SIL Open Font License and bundled locally (no CDN).
import "@fontsource/inter/400.css";
import "@fontsource/inter/700.css";
import "@fontsource/montserrat/400.css";
import "@fontsource/montserrat/700.css";
import "@fontsource/montserrat/900.css";
import "@fontsource/playfair-display/400.css";
import "@fontsource/playfair-display/700.css";
import "@fontsource/oswald/400.css";
import "@fontsource/oswald/700.css";
import "@fontsource/lora/400.css";
import "@fontsource/lora/700.css";
import "@fontsource/bebas-neue/400.css";
import "@fontsource/pacifico/400.css";
import "@fontsource/roboto-slab/400.css";
import "@fontsource/roboto-slab/700.css";
import "@fontsource/dm-serif-display/400.css";
import "@fontsource/space-grotesk/400.css";
import "@fontsource/space-grotesk/700.css";

export const FONT_FAMILIES = [
  "Inter",
  "Montserrat",
  "Playfair Display",
  "Oswald",
  "Lora",
  "Bebas Neue",
  "Pacifico",
  "Roboto Slab",
  "DM Serif Display",
  "Space Grotesk",
] as const;

/** Ensures a font face is loaded before canvas text rendering uses it. */
export async function ensureFont(family: string, weight: string | number = 400) {
  if (!document.fonts) return;
  try {
    await document.fonts.load(`${weight} 16px "${family}"`);
  } catch {
    /* fall back to system font */
  }
}

export async function preloadFonts() {
  await Promise.all(FONT_FAMILIES.flatMap((f) => [ensureFont(f, 400), ensureFont(f, 700)]));
}
