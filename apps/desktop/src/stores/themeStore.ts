import { create } from "zustand";

export type ThemeMode = "dark" | "light";
export type MessageDensity = "comfortable" | "compact";
export type AccentPreset = "indigo" | "emerald" | "amber" | "rose" | "cyan";
export type FontScale = "sm" | "md" | "lg";
export type TimeFormat = "24h" | "12h";

export interface AnimationPrefs {
  animTabSlider: boolean;
  animSwitches: boolean;
  animIcons: boolean;
  animModals: boolean;
  animMessages: boolean;
  animProfileEffects: boolean;
}

interface PersistedPrefs extends Partial<AnimationPrefs> {
  theme?: ThemeMode;
  density?: MessageDensity;
  reducedMotion?: boolean;
  uiSoundsEnabled?: boolean;
  accentPreset?: AccentPreset;
  fontScale?: FontScale;
  timeFormat?: TimeFormat;
  sidebarWidth?: number;
  memberListWidth?: number;
  uiZoom?: number;
}

const PREFS_KEY = "vox_appearance_prefs";

function loadPrefs(): PersistedPrefs {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(PREFS_KEY);
    if (!raw) return {};
    return JSON.parse(raw) as PersistedPrefs;
  } catch {
    return {};
  }
}

function savePrefs(prefs: PersistedPrefs): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota errors
  }
}

function detectOsReducedMotion(): boolean {
  if (typeof window === "undefined" || !window.matchMedia) return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function clamp(val: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, val));
}

export interface ThemeState extends AnimationPrefs {
  theme: ThemeMode;
  density: MessageDensity;
  reducedMotion: boolean;
  uiSoundsEnabled: boolean;
  accentPreset: AccentPreset;
  fontScale: FontScale;
  timeFormat: TimeFormat;
  sidebarWidth: number;
  memberListWidth: number;
  uiZoom: number;
  setTheme: (theme: ThemeMode) => void;
  toggleTheme: () => void;
  setDensity: (density: MessageDensity) => void;
  setReducedMotion: (reduced: boolean) => void;
  setUiSoundsEnabled: (enabled: boolean) => void;
  setAccentPreset: (preset: AccentPreset) => void;
  setFontScale: (scale: FontScale) => void;
  setTimeFormat: (fmt: TimeFormat) => void;
  setSidebarWidth: (width: number) => void;
  setMemberListWidth: (width: number) => void;
  setUiZoom: (zoom: number) => void;
  stepUiZoom: (delta: number) => number;
  resetUiZoom: () => number;
  resetLayout: () => void;
  setAnimationPref: (key: keyof AnimationPrefs, value: boolean) => void;
}

function applyDocumentPrefs(state: {
  theme: ThemeMode;
  reducedMotion: boolean;
  accentPreset: AccentPreset;
  fontScale: FontScale;
  uiZoom: number;
  animTabSlider: boolean;
  animSwitches: boolean;
  animIcons: boolean;
  animModals: boolean;
  animMessages: boolean;
  animProfileEffects: boolean;
}): void {
  if (typeof document === "undefined") return;
  const el = document.documentElement;
  el.dataset.theme = state.theme;
  el.dataset.reducedMotion = state.reducedMotion ? "true" : "false";
  el.dataset.accentPreset = state.accentPreset;
  el.dataset.fontScale = state.fontScale;
  el.dataset.animTabSlider = !state.reducedMotion && state.animTabSlider ? "true" : "false";
  el.dataset.animSwitches = !state.reducedMotion && state.animSwitches ? "true" : "false";
  el.dataset.animIcons = !state.reducedMotion && state.animIcons ? "true" : "false";
  el.dataset.animModals = !state.reducedMotion && state.animModals ? "true" : "false";
  el.dataset.animMessages = !state.reducedMotion && state.animMessages ? "true" : "false";
  el.dataset.animProfileEffects =
    !state.reducedMotion && state.animProfileEffects ? "true" : "false";
  el.style.zoom = state.uiZoom === 1 ? "" : String(state.uiZoom);
}

const initial = loadPrefs();
const initialTheme: ThemeMode = initial.theme === "light" ? "light" : "dark";
const initialDensity: MessageDensity = initial.density === "compact" ? "compact" : "comfortable";
const initialReducedMotion: boolean =
  typeof initial.reducedMotion === "boolean" ? initial.reducedMotion : detectOsReducedMotion();
const initialUiSoundsEnabled: boolean =
  typeof initial.uiSoundsEnabled === "boolean" ? initial.uiSoundsEnabled : true;
const initialAccentPreset: AccentPreset =
  initial.accentPreset &&
  ["indigo", "emerald", "amber", "rose", "cyan"].includes(initial.accentPreset)
    ? initial.accentPreset
    : "indigo";
const initialFontScale: FontScale =
  initial.fontScale && ["sm", "md", "lg"].includes(initial.fontScale) ? initial.fontScale : "md";
const initialTimeFormat: TimeFormat = initial.timeFormat === "12h" ? "12h" : "24h";
const initialSidebarWidth =
  typeof initial.sidebarWidth === "number" ? clamp(initial.sidebarWidth, 180, 420) : 240;
const initialMemberListWidth =
  typeof initial.memberListWidth === "number" ? clamp(initial.memberListWidth, 140, 400) : 240;
const initialUiZoom =
  typeof initial.uiZoom === "number" ? Math.round(clamp(initial.uiZoom, 0.75, 1.4) * 100) / 100 : 1;

const initialAnim: AnimationPrefs = {
  animTabSlider: typeof initial.animTabSlider === "boolean" ? initial.animTabSlider : true,
  animSwitches: typeof initial.animSwitches === "boolean" ? initial.animSwitches : true,
  animIcons: typeof initial.animIcons === "boolean" ? initial.animIcons : true,
  animModals: typeof initial.animModals === "boolean" ? initial.animModals : true,
  animMessages: typeof initial.animMessages === "boolean" ? initial.animMessages : true,
  animProfileEffects:
    typeof initial.animProfileEffects === "boolean" ? initial.animProfileEffects : true,
};

applyDocumentPrefs({
  theme: initialTheme,
  reducedMotion: initialReducedMotion,
  accentPreset: initialAccentPreset,
  fontScale: initialFontScale,
  uiZoom: initialUiZoom,
  ...initialAnim,
});

function persistAll(s: ThemeState): void {
  applyDocumentPrefs(s);
  savePrefs({
    theme: s.theme,
    density: s.density,
    reducedMotion: s.reducedMotion,
    uiSoundsEnabled: s.uiSoundsEnabled,
    accentPreset: s.accentPreset,
    fontScale: s.fontScale,
    timeFormat: s.timeFormat,
    sidebarWidth: s.sidebarWidth,
    memberListWidth: s.memberListWidth,
    uiZoom: s.uiZoom,
    animTabSlider: s.animTabSlider,
    animSwitches: s.animSwitches,
    animIcons: s.animIcons,
    animModals: s.animModals,
    animMessages: s.animMessages,
    animProfileEffects: s.animProfileEffects,
  });
}

export const useThemeStore = create<ThemeState>((set, get) => ({
  theme: initialTheme,
  density: initialDensity,
  reducedMotion: initialReducedMotion,
  uiSoundsEnabled: initialUiSoundsEnabled,
  accentPreset: initialAccentPreset,
  fontScale: initialFontScale,
  timeFormat: initialTimeFormat,
  sidebarWidth: initialSidebarWidth,
  memberListWidth: initialMemberListWidth,
  uiZoom: initialUiZoom,
  ...initialAnim,

  setTheme: (theme) => {
    const next = { ...get(), theme };
    persistAll(next);
    set({ theme });
  },
  toggleTheme: () => {
    const next: ThemeMode = get().theme === "dark" ? "light" : "dark";
    get().setTheme(next);
  },
  setDensity: (density) => {
    const next = { ...get(), density };
    persistAll(next);
    set({ density });
  },
  setReducedMotion: (reducedMotion) => {
    const next = { ...get(), reducedMotion };
    persistAll(next);
    set({ reducedMotion });
  },
  setUiSoundsEnabled: (uiSoundsEnabled) => {
    const next = { ...get(), uiSoundsEnabled };
    persistAll(next);
    set({ uiSoundsEnabled });
  },
  setAccentPreset: (accentPreset) => {
    const next = { ...get(), accentPreset };
    persistAll(next);
    set({ accentPreset });
  },
  setFontScale: (fontScale) => {
    const next = { ...get(), fontScale };
    persistAll(next);
    set({ fontScale });
  },
  setTimeFormat: (timeFormat) => {
    const next = { ...get(), timeFormat };
    persistAll(next);
    set({ timeFormat });
  },
  setSidebarWidth: (width) => {
    const sidebarWidth = Math.round(clamp(width, 180, 420));
    const next = { ...get(), sidebarWidth };
    persistAll(next);
    set({ sidebarWidth });
  },
  setMemberListWidth: (width) => {
    const memberListWidth = Math.round(clamp(width, 140, 400));
    const next = { ...get(), memberListWidth };
    persistAll(next);
    set({ memberListWidth });
  },
  setUiZoom: (zoom) => {
    const uiZoom = Math.round(clamp(zoom, 0.75, 1.4) * 100) / 100;
    const next = { ...get(), uiZoom };
    persistAll(next);
    set({ uiZoom });
  },
  stepUiZoom: (delta) => {
    const uiZoom = Math.round(clamp(get().uiZoom + delta, 0.75, 1.4) * 100) / 100;
    const next = { ...get(), uiZoom };
    persistAll(next);
    set({ uiZoom });
    return uiZoom;
  },
  resetUiZoom: () => {
    const next = { ...get(), uiZoom: 1 };
    persistAll(next);
    set({ uiZoom: 1 });
    return 1;
  },
  resetLayout: () => {
    const next = { ...get(), sidebarWidth: 240, memberListWidth: 240, uiZoom: 1 };
    persistAll(next);
    set({ sidebarWidth: 240, memberListWidth: 240, uiZoom: 1 });
  },
  setAnimationPref: (key, value) => {
    const next = { ...get(), [key]: value };
    persistAll(next);
    set({ [key]: value } as Pick<ThemeState, typeof key>);
  },
}));
