import { useEffect, useRef, useState } from "react";
import type { Activity, SystemStats } from "../shared/types";
import { useTauriEvent } from "../shared/useTauriEvent";

/** true mientras una app ocupa toda la pantalla (juegos, vídeo, F11…). */
export function useFullscreen(): boolean {
  const [fullscreen, setFullscreen] = useState(false);
  useTauriEvent<boolean>("fullscreen", setFullscreen);
  return fullscreen;
}

/** Una ventana llega al borde de arriba donde está el Island (p. ej. pestañas de Chrome). */
export function useTuck(): boolean {
  const [tucked, setTucked] = useState(false);
  useTauriEvent<boolean>("island-tuck", setTucked);
  return tucked;
}

interface DeviceAlert {
  kind: "usb" | "audio";
  name: string;
  connected: boolean;
}

/** Avisos al conectar un USB o cambiar la salida de audio (duran 4 s). */
export function useDeviceAlerts(): Activity[] {
  const [alerts, setAlerts] = useState<Activity[]>([]);
  const n = useRef(0);

  useTauriEvent<DeviceAlert>("device-alert", (a) => {
    const id = `device-${++n.current}`;
    const activity: Activity =
      a.kind === "usb"
        ? {
            id,
            title: a.connected ? "USB conectado" : "USB retirado",
            subtitle: a.name,
            icon: a.connected ? "⇪" : "⏏",
            accent: a.connected ? "#38bdf8" : "#94a3b8",
            priority: 35,
          }
        : {
            id,
            title: a.name,
            subtitle: "Ahora suena por aquí",
            icon: "🎧",
            accent: "#a78bfa",
            priority: 35,
          };
    setAlerts((list) => [...list, activity]);
    window.setTimeout(() => setAlerts((list) => list.filter((x) => x.id !== id)), 4000);
  });

  return alerts;
}

/**
 * Aviso de batería baja: aparece 8 s al bajar del umbral y cada 5 % más,
 * mientras no se conecte el cargador.
 */
export function useLowBattery(system: SystemStats | null, threshold: number): Activity[] {
  const [alert, setAlert] = useState<Activity | null>(null);
  const lastWarned = useRef<number | null>(null);
  const battery = system?.battery;

  // biome-ignore lint/correctness/useExhaustiveDependencies: `battery` es un objeto nuevo en cada lectura; importan sus valores.
  useEffect(() => {
    if (!battery || threshold <= 0) return;
    if (battery.charging || battery.percent > threshold) {
      lastWarned.current = null;
      setAlert(null);
      return;
    }
    // Avisar al cruzar el umbral y en cada escalón de 5 % por debajo.
    const step = Math.floor(battery.percent / 5);
    if (lastWarned.current !== null && step >= lastWarned.current) return;
    lastWarned.current = step;
    setAlert({
      id: `battery-low-${battery.percent}`,
      title: `Batería baja · ${battery.percent}%`,
      subtitle: "Conecta el cargador",
      icon: "🪫",
      accent: "#f87171",
      progress: battery.percent / 100,
      priority: 30,
    });
    const t = window.setTimeout(() => setAlert(null), 8000);
    return () => window.clearTimeout(t);
  }, [battery?.percent, battery?.charging, threshold]);

  return alert ? [alert] : [];
}
