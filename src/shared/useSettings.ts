import { useCallback, useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { useTauriEvent } from "./useTauriEvent";

/** src-tauri/src/settings.rs */
export interface Settings {
  theme: "dark" | "light" | "auto";
  accent: string;
  clock24: boolean;
  visualizer: boolean;
  ambient: boolean;
  volumeHud: boolean;
  weatherCity: string;
  weatherLat: number | null;
  weatherLon: number | null;
  tempUnit: "c" | "f";
  shelfPersist: boolean;
  hideTaskbar: boolean;
  dockMode: "fixed" | "autohide" | "smart";
  dockPreviews: boolean;
  dockExtras: boolean;
  winHotkeys: boolean;
  brightnessHud: boolean;
  customVolumeKeys: boolean;
  dockAllMonitors: boolean;
  dockOwnWindows: boolean;
  dockStatus: boolean;
  islandStyle: IslandStyle;
  islandShape: IslandShape;
  dockStyle: DockStyle;
  dockLayout: DockLayout;
  motion: "full" | "reduced";
  lyrics: boolean;
  lyricsInPill: boolean;
  musicStatus: boolean;
  musicLayout: MusicLayout;
  widgetA: WidgetKind;
  widgetB: WidgetKind;
  worldClockTz: string;
  hideInFullscreen: boolean;
  deviceAlerts: boolean;
  lowBattery: number;
  onboarded: boolean;
  autostart: boolean;
  components: Components;
  islandMakeWay: boolean;
}

/** Qué se usa: Island y dock, solo el Island o solo el dock. */
export type Components = "both" | "island" | "dock";

export type WidgetKind = "weather" | "worldclock" | "moon" | "battery" | "system" | "pomodoro" | "nexttask";

export type IslandStyle =
  | "classic"
  | "glass"
  | "neon"
  | "aurora"
  | "holo"
  | "outline"
  | "gradient"
  | "sunset"
  | "pearl"
  | "terminal";
export type IslandShape = "pill" | "notch" | "squircle";
/** live: dos líneas tipo Live Activity · player: reproductor con barra de progreso. */
export type MusicLayout = "live" | "player";
export type DockStyle = "glass" | "solid" | "minimal" | "neon" | "holo" | "aurora" | "ambient" | "frost";
export type DockLayout = "floating" | "full" | "split";

export const DEFAULT_SETTINGS: Settings = {
  theme: "dark",
  accent: "#6e8bff",
  clock24: true,
  visualizer: true,
  ambient: true,
  volumeHud: true,
  weatherCity: "",
  weatherLat: null,
  weatherLon: null,
  tempUnit: "c",
  shelfPersist: false,
  hideTaskbar: false,
  dockMode: "fixed",
  dockPreviews: true,
  dockExtras: true,
  winHotkeys: true,
  brightnessHud: true,
  customVolumeKeys: false,
  dockAllMonitors: true,
  dockOwnWindows: true,
  dockStatus: true,
  islandStyle: "classic",
  islandShape: "pill",
  dockStyle: "glass",
  dockLayout: "floating",
  motion: "full",
  lyrics: true,
  lyricsInPill: true,
  musicStatus: true,
  musicLayout: "live",
  widgetA: "worldclock",
  widgetB: "moon",
  worldClockTz: "America/New_York",
  hideInFullscreen: true,
  deviceAlerts: true,
  lowBattery: 20,
  onboarded: false,
  autostart: false,
  components: "both",
  islandMakeWay: true,
};

function systemPrefersLight() {
  return window.matchMedia?.("(prefers-color-scheme: light)").matches ?? false;
}

/** Aplica tema y color de acento a la página (variables CSS). */
function applyTheme(s: Settings) {
  const root = document.documentElement;
  const light = s.theme === "light" || (s.theme === "auto" && systemPrefersLight());
  root.dataset.theme = light ? "light" : "dark";
  root.dataset.motion = s.motion;
  root.style.setProperty("--accent", s.accent);
}

/** Ajustes compartidos por todas las ventanas; se actualizan en vivo. */
export function useSettings() {
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);

  useEffect(() => {
    invoke<Settings>("get_settings")
      .then(setSettings)
      .catch(() => {});
  }, []);
  useTauriEvent<Settings>("settings-changed", setSettings);

  useEffect(() => {
    applyTheme(settings);
    if (settings.theme !== "auto") return;
    const mq = window.matchMedia("(prefers-color-scheme: light)");
    const onChange = () => applyTheme(settings);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, [settings]);

  const update = useCallback(async (patch: Partial<Settings>) => {
    setSettings((s) => ({ ...s, ...patch }));
    try {
      setSettings(await invoke<Settings>("update_settings", { patch }));
    } catch {
      /* el backend avisará con settings-changed si algo cambia */
    }
  }, []);

  return [settings, update] as const;
}
