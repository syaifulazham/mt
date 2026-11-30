import type { CSSProperties } from "react";

// Generator card colours: six ready-made styles, or any custom colour (hex).
// Stored on the generator as config.cardColor — a preset key or "#rrggbb".

export type CardPreset = { key: string; label: string; bg: string; border: string; accent: string };

export const CARD_PRESETS: CardPreset[] = [
  { key: "default", label: "Putih",   bg: "#ffffff", border: "#e4e4e7", accent: "#27272a" },
  { key: "sky",     label: "Biru",    bg: "#f0f9ff", border: "#7dd3fc", accent: "#075985" },
  { key: "emerald", label: "Hijau",   bg: "#ecfdf5", border: "#6ee7b7", accent: "#065f46" },
  { key: "amber",   label: "Kuning",  bg: "#fffbeb", border: "#fcd34d", accent: "#92400e" },
  { key: "rose",    label: "Merah",   bg: "#fff1f2", border: "#fda4af", accent: "#9f1239" },
  { key: "violet",  label: "Ungu",    bg: "#f5f3ff", border: "#c4b5fd", accent: "#5b21b6" },
];

export const isHexColor = (v: string | undefined | null): boolean => !!v && /^#[0-9a-f]{6}$/i.test(v);

/** Mix a hex colour with white (amount 0 = white, 1 = the colour). */
function tint(hex: string, amount: number): string {
  const n = parseInt(hex.slice(1), 16);
  const ch = (shift: number) => Math.round(255 - (255 - ((n >> shift) & 255)) * amount);
  return `rgb(${ch(16)}, ${ch(8)}, ${ch(0)})`;
}

/** Darken a hex colour for readable header text. */
function shade(hex: string, amount: number): string {
  const n = parseInt(hex.slice(1), 16);
  const ch = (shift: number) => Math.round(((n >> shift) & 255) * (1 - amount));
  return `rgb(${ch(16)}, ${ch(8)}, ${ch(0)})`;
}

/** Background, border and header colours for a stored cardColor. */
export function cardColors(value: string | undefined | null): { bg: string; border: string; accent: string } {
  if (value && isHexColor(value)) return { bg: tint(value, 0.1), border: tint(value, 0.55), accent: shade(value, 0.45) };
  return CARD_PRESETS.find(p => p.key === value) ?? CARD_PRESETS[0];
}

export function cardStyle(value: string | undefined | null): CSSProperties {
  const c = cardColors(value);
  return { backgroundColor: c.bg, borderColor: c.border };
}
