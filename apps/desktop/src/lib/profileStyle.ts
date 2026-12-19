import type { CSSProperties } from "react";

import type { ProfileStyleDto } from "./ipc";

export const PROFILE_FONT_OPTIONS: { id: string; label: string; cssFont: string }[] = [
  { id: "default", label: "Inter (Default)", cssFont: '"Inter", system-ui, sans-serif' },
  {
    id: "display",
    label: "Space Grotesk",
    cssFont: '"Space Grotesk", "Inter", system-ui, sans-serif',
  },
  { id: "serif", label: "Editorial Serif", cssFont: 'Georgia, "Times New Roman", serif' },
  { id: "mono", label: "JetBrains Mono", cssFont: '"JetBrains Mono", ui-monospace, monospace' },
  {
    id: "rounded",
    label: "Rounded UI",
    cssFont: '"Segoe UI Variable", "Nunito", system-ui, sans-serif',
  },
];

export const PROFILE_BORDER_OPTIONS: { id: string; label: string }[] = [
  { id: "default", label: "Subtle" },
  { id: "accent", label: "Solid Accent" },
  { id: "glow", label: "Soft Glow" },
  { id: "gradient", label: "Indigo Gradient" },
  { id: "double", label: "Double Frame" },
];

export const PROFILE_OVERLAY_OPTIONS: { id: string; label: string; gradient?: string }[] = [
  { id: "none", label: "None" },
  {
    id: "midnight",
    label: "Midnight Ink",
    gradient: "linear-gradient(160deg, rgba(17, 24, 39, 0.92), rgba(30, 41, 59, 0.85))",
  },
  {
    id: "aurora",
    label: "Aurora",
    gradient: "linear-gradient(155deg, rgba(16, 185, 129, 0.18), rgba(73, 76, 209, 0.24))",
  },
  {
    id: "sunset",
    label: "Sunset Ember",
    gradient: "linear-gradient(155deg, rgba(244, 63, 94, 0.2), rgba(245, 158, 11, 0.16))",
  },
  {
    id: "forest",
    label: "Deep Pine",
    gradient: "linear-gradient(160deg, rgba(6, 78, 59, 0.35), rgba(15, 23, 42, 0.85))",
  },
  {
    id: "glass",
    label: "Frosted Glass",
    gradient: "linear-gradient(160deg, rgba(255, 255, 255, 0.08), rgba(88, 91, 232, 0.12))",
  },
];

export const PROFILE_ANIMATION_OPTIONS: { id: string; label: string }[] = [
  { id: "none", label: "None" },
  { id: "shimmer", label: "Card Shimmer" },
  { id: "float_glow", label: "Ambient Glow" },
  { id: "pulse_border", label: "Border Pulse" },
  { id: "prism", label: "Prism Tint" },
];

export const PROFILE_COLOR_SWATCHES = [
  "#585be8",
  "#10b981",
  "#f59e0b",
  "#f43f5e",
  "#06b6d4",
  "#a855f7",
];

export function resolveProfileCardAppearance(style?: ProfileStyleDto | null): {
  className: string;
  inlineStyle: CSSProperties;
  overlayGradient?: string;
} {
  const s = style ?? {};
  const fontEntry = PROFILE_FONT_OPTIONS.find((f) => f.id === s.font);
  const overlayEntry = PROFILE_OVERLAY_OPTIONS.find((o) => o.id === s.overlay);
  const accent =
    s.border_color && /^#[0-9a-fA-F]{6}$/.test(s.border_color) ? s.border_color : "#585be8";

  const inlineStyle: CSSProperties & Record<string, string> = {};
  if (fontEntry && fontEntry.id !== "default") {
    inlineStyle.fontFamily = fontEntry.cssFont;
  }
  inlineStyle["--vekko-profile-glow"] = `${accent}66`;

  let borderClass = "border border-[var(--vekko-border-subtle)]";
  if (s.border_style === "accent") {
    borderClass = "border-2";
    inlineStyle.borderColor = accent;
  } else if (s.border_style === "glow") {
    borderClass = "border-2";
    inlineStyle.borderColor = accent;
    inlineStyle.boxShadow = `0 0 24px -4px ${accent}66`;
  } else if (s.border_style === "double") {
    borderClass = "border-4 border-double";
    inlineStyle.borderColor = accent;
  } else if (s.border_style === "gradient") {
    borderClass = "border-2";
    inlineStyle.borderColor = accent;
    inlineStyle.boxShadow = `inset 0 0 0 1px ${accent}55, 0 10px 28px -8px ${accent}55`;
  }

  const animClass =
    s.animation && s.animation !== "none" ? `vekko-profile-anim-${s.animation}` : "";

  return {
    className: `${borderClass} ${animClass}`.trim(),
    inlineStyle,
    overlayGradient: overlayEntry?.gradient,
  };
}
