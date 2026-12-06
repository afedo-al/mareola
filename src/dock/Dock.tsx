import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent } from "react";
import {
  AnimatePresence,
  MotionConfig,
  motion,
  useMotionValue,
  useSpring,
  useTransform,
  type MotionValue,
} from "motion/react";
import { invoke } from "@tauri-apps/api/core";
import { Menu } from "@tauri-apps/api/menu";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import type { MediaState, PinnedApp, Radios, SystemStats, WindowInfo } from "../shared/types";
import { useAmbientColor } from "../shared/useAmbientColor";
import { useTauriEvent } from "../shared/useTauriEvent";
import { useSettings } from "../shared/useSettings";

/** Etiqueta de esta ventana: "dock" en el monitor principal, "dock-N" en los demás. */
const DOCK_LABEL = (() => {
  try {
    return getCurrentWebviewWindow().label;
  } catch {
    return "dock";
  }
})();

/** Una entrada del dock: app anclada, abierta, o ambas. */
interface Item {
  key: string;
  name: string;
  path: string;
  icon: string | null;
  pinned: boolean;
  windows: WindowInfo[];
}

const BASE = 44;
// Ampliación sutil: solo crece el icono bajo el cursor y un poco sus vecinos.
const MAX = 52;
const RANGE = 110;
const SHEEN_STYLES = ["neon", "holo", "aurora", "ambient"];
const spring = { type: "spring", stiffness: 500, damping: 30 } as const;

const keyOf = (path: string) => path.toLowerCase();
const isUwpHost = (path: string) => /applicationframehost\.exe$/i.test(path);

function usePinned() {
  const [pinned, setPinned] = useState<PinnedApp[]>([]);
  useEffect(() => {
    invoke<PinnedApp[]>("get_pinned")
      .then(setPinned)
      .catch(() => {});
  }, []);
  const save = useCallback((next: PinnedApp[]) => {
    setPinned(next);
    invoke("set_pinned", { list: next.map(({ path, name }) => ({ path, name })) }).catch(() => {});
  }, []);
  return [pinned, save] as const;
}

/** Ancladas primero (en su orden), luego las abiertas en orden de aparición. */
function useItems(windows: WindowInfo[], pinned: PinnedApp[]): Item[] {
  const order = useRef<string[]>([]);
  return useMemo(() => {
    const running = new Map<string, Item>();
    for (const w of windows) {
      const key = w.exe && !isUwpHost(w.exe) ? keyOf(w.exe) : `hwnd:${w.hwnd}`;
      const item = running.get(key);
      if (item) {
        item.windows.push(w);
        item.icon ??= w.icon;
      } else {
        running.set(key, { key, name: w.appName || w.title, path: w.exe, icon: w.icon, pinned: false, windows: [w] });
      }
    }
    const pinnedItems: Item[] = pinned.map((p) => {
      const r = running.get(keyOf(p.path));
      running.delete(keyOf(p.path));
      return {
        key: keyOf(p.path),
        name: p.name,
        path: p.path,
        icon: r?.icon ?? p.icon,
        pinned: true,
        windows: r?.windows ?? [],
      };
    });
    order.current = [
      ...order.current.filter((k) => running.has(k)),
      ...[...running.keys()].filter((k) => !order.current.includes(k)),
    ];
    return [...pinnedItems, ...order.current.map((k) => running.get(k)!)];
  }, [windows, pinned]);
}

/** Abre la app si está cerrada; si no, enfoca su ventana (rotando si hay varias). */
function openItem(item: Item) {
  if (item.windows.length === 0) {
    invoke("launch_app", { path: item.path }).catch(() => {});
    return;
  }
  const ws = item.windows;
  const current = ws.findIndex((w) => w.active);
  const target = ws.length > 1 && current >= 0 ? ws[(current + 1) % ws.length] : ws[0];
  invoke("activate_window", { hwnd: target.hwnd }).catch(() => {});
}

interface Extra {
  id: string;
  name: string;
  icon: string | null;
  full: boolean | null;
}

/** Descargas, Documentos y Papelera (la papelera cambia de icono si tiene algo). */
function useExtras(enabled: boolean) {
  const [extras, setExtras] = useState<Extra[]>([]);
  useEffect(() => {
    if (!enabled) {
      setExtras([]);
      return;
    }
    const load = () =>
      invoke<Extra[] | null>("get_dock_extras")
        .then((x) => setExtras(x ?? []))
        .catch(() => {});
    load();
    const t = window.setInterval(load, 15_000);
    return () => window.clearInterval(t);
  }, [enabled]);
  return extras;
}

export function Dock() {
  const [settings] = useSettings();
  const [allWindows, setWindows] = useState<WindowInfo[]>([]);
  const [pinned, savePinned] = usePinned();
  const [visible, setVisible] = useState(true);
  const [monitor, setMonitor] = useState<number | null>(null);
  const mouseX = useMotionValue(Infinity);
  // Hay un dock por monitor; el principal ("dock") lleva los accesos rápidos.
  const isPrimary = DOCK_LABEL === "dock";
  const extras = useExtras(settings.dockExtras && isPrimary);
  const artwork = useArtwork(settings.dockStyle === "ambient");
  const ambient = useAmbientColor(artwork, settings.accent);

  useEffect(() => {
    invoke<WindowInfo[]>("list_windows")
      .then(setWindows)
      .catch(() => {});
    // El monitor de este dock puede cambiar si se reordenan las pantallas.
    const load = () =>
      invoke<number>("dock_monitor")
        .then(setMonitor)
        .catch(() => {});
    load();
    const t = window.setInterval(load, 5000);
    return () => window.clearInterval(t);
  }, []);
  useTauriEvent<WindowInfo[]>("windows-changed", setWindows);
  useTauriEvent<boolean>("dock-visibility", setVisible);

  const windows = useMemo(
    () => (settings.dockOwnWindows && monitor !== null ? allWindows.filter((w) => w.monitor === monitor) : allWindows),
    [allWindows, monitor, settings.dockOwnWindows],
  );
  const items = useItems(windows, pinned);
  const firstUnpinned = items.findIndex((i) => !i.pinned);

  // Win + número: la app N del dock.
  useTauriEvent<number>("dock-hotkey", (n) => {
    const item = items[n - 1];
    if (item) openItem(item);
  });

  // Al arrancar, los iconos entran en cascada; después, sin retraso.
  const [cascade, setCascade] = useState(true);
  useEffect(() => {
    const t = window.setTimeout(() => setCascade(false), 1800);
    return () => window.clearTimeout(t);
  }, []);

  const togglePin = (item: Item) => {
    if (item.pinned) savePinned(pinned.filter((p) => keyOf(p.path) !== item.key));
    else savePinned([...pinned, { path: item.path, name: item.name, icon: item.icon }]);
  };

  // Forma del dock: en "Cápsulas" cada segmento lleva su propia superficie.
  const layout = settings.dockLayout;
  const split = layout === "split";
  const edge = settings.dockStyle === "neon" ? "neon-edge" : settings.dockStyle === "holo" ? "holo-edge" : "";
  // El canto de luz («shine») solo en los estilos llamativos; los sobrios llevan un borde fino.
  const surface = `surface ${SHEEN_STYLES.includes(settings.dockStyle) ? "shine" : ""} ${edge}`;
  const layers = <SurfaceLayers style={settings.dockStyle} sheenKey={visible ? "on" : "off"} />;
  const seg = (name: string) => (split ? `dock-seg ${surface} seg-${name}` : `dock-seg seg-${name}`);

  return (
    <MotionConfig reducedMotion={settings.motion === "reduced" ? "always" : "user"}>
      <div
        className="dock-stage"
        data-style={settings.dockStyle}
        data-layout={layout}
        style={{ "--ambient": ambient } as CSSProperties}
      >
        <motion.div
          className={`dock ${split ? "" : surface}`}
          layout
          initial={{ y: 40, opacity: 0, scale: 0.96 }}
          animate={{ y: visible ? 0 : 92, opacity: visible ? 1 : 0, scale: 1 }}
          transition={spring}
          onMouseMove={(e) => mouseX.set(e.clientX)}
          onMouseLeave={() => mouseX.set(Infinity)}
        >
          {!split && layers}

          <motion.div layout className={seg("start")} transition={spring}>
            {split && layers}
            <StartButton mouseX={mouseX} />
          </motion.div>
          {!split && <span className="separator" />}

          <motion.div layout className={seg("apps")} transition={spring}>
            {split && layers}
            <AnimatePresence initial={true}>
              {items.map((item, i) => [
                i === firstUnpinned && firstUnpinned > 0 && (
                  <motion.span layout key="sep-pinned" className="separator" />
                ),
                <DockItem
                  key={item.key}
                  item={item}
                  mouseX={mouseX}
                  previews={settings.dockPreviews}
                  delay={cascade ? 0.15 + i * 0.035 : 0}
                  onTogglePin={() => togglePin(item)}
                />,
              ])}
            </AnimatePresence>
          </motion.div>

          {extras.length > 0 && (
            <>
              {!split && <span className="separator" />}
              <motion.div layout className={seg("extras")} transition={spring}>
                {split && layers}
                <AnimatePresence initial={true}>
                  {extras.map((x) => (
                    <ExtraItem key={`extra-${x.id}`} extra={x} mouseX={mouseX} />
                  ))}
                </AnimatePresence>
              </motion.div>
            </>
          )}

          {settings.dockStatus && (
            <>
              {!split && <span className="separator seg-status-sep" />}
              <motion.div layout className={seg("status")} transition={spring}>
                {split && layers}
                <StatusArea clock24={settings.clock24} />
              </motion.div>
            </>
          )}
        </motion.div>
      </div>
    </MotionConfig>
  );
}

/** Capas de fondo de una superficie: reflejo al aparecer y, en "Aurora", luces. */
function SurfaceLayers({ style, sheenKey }: { style: string; sheenKey: string }) {
  return (
    <span className="surface-bg" aria-hidden="true">
      {style === "aurora" && (
        <>
          <i className="dock-aurora d1" />
          <i className="dock-aurora d2" />
          <i className="dock-aurora d3" />
        </>
      )}
      {/* El reflejo al aparecer, solo en los estilos llamativos. */}
      {SHEEN_STYLES.includes(style) && <span className="dock-sheen" key={sheenKey} />}
    </span>
  );
}

/** Carátula de lo que suena, para el estilo "Ambiente". */
function useArtwork(enabled: boolean): string | null {
  const [art, setArt] = useState<string | null>(null);
  useEffect(() => {
    if (!enabled) {
      setArt(null);
      return;
    }
    invoke<MediaState | null>("media_current")
      .then((m) => setArt(m?.artwork ?? null))
      .catch(() => {});
  }, [enabled]);
  useTauriEvent<MediaState | null>("media-update", (m) => enabled && setArt(m?.artwork ?? null));
  return art;
}

/**
 * Zona de estado propia (sustituye a la de la barra nativa): Wi-Fi, volumen y
 * batería abren la Configuración rápida de Windows; el reloj, el panel de
 * notificaciones y calendario.
 */
function StatusArea({ clock24 }: { clock24: boolean }) {
  const [stats, setStats] = useState<SystemStats | null>(null);
  const [radios, setRadios] = useState<Radios | null>(null);
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    invoke<SystemStats | null>("system_stats")
      .then((s) => s && setStats(s))
      .catch(() => {});
    const loadRadios = () =>
      invoke<Radios>("get_radios")
        .then(setRadios)
        .catch(() => {});
    loadRadios();
    const r = window.setInterval(loadRadios, 15_000);
    // El reloj muestra horas y minutos: basta con actualizarlo al cambiar de minuto.
    let c = 0;
    const tick = () => {
      const d = new Date();
      setNow(d);
      c = window.setTimeout(tick, 60_000 - d.getSeconds() * 1000 - d.getMilliseconds() + 15);
    };
    tick();
    return () => {
      window.clearInterval(r);
      window.clearTimeout(c);
    };
  }, []);
  useTauriEvent<SystemStats>("system-stats", setStats);

  const open = (kind: "quick" | "notifications") => invoke("open_shell_flyout", { kind }).catch(() => {});
  const vol = stats?.volume;
  const battery = stats?.battery;
  const waves = !vol || vol.muted ? 0 : vol.level > 0.66 ? 3 : vol.level > 0.33 ? 2 : vol.level > 0 ? 1 : 0;

  return (
    <motion.div layout className="status" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
      <button type="button" className="status-group" title="Configuración rápida" onClick={() => open("quick")}>
        {radios?.wifi != null && (
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            className={radios.wifi ? "" : "off"}
            aria-label={radios.wifi ? "Wi-Fi activado" : "Wi-Fi desactivado"}
          >
            <path d="M12 18.5a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3zM12 13a7 7 0 0 1 5 2.1l-1.4 1.4a5 5 0 0 0-7.2 0L7 15.1A7 7 0 0 1 12 13zm0-5a12 12 0 0 1 8.5 3.5l-1.4 1.4a10 10 0 0 0-14.2 0L3.5 11.5A12 12 0 0 1 12 8z" />
          </svg>
        )}
        <svg
          aria-hidden="true"
          viewBox="0 0 24 24"
          aria-label={vol ? `Volumen ${Math.round(vol.level * 100)}%` : "Volumen"}
        >
          <path d="M4 9h4l5-4v14l-5-4H4z" />
          {vol?.muted && <path d="M16 9l5 5m0-5-5 5" className="stroke" />}
          {[1, 2, 3].map((n) => (
            <path
              key={n}
              className="stroke"
              d={n === 1 ? "M15.5 10a3 3 0 0 1 0 4" : n === 2 ? "M17.5 8a6 6 0 0 1 0 8" : "M19.5 6a9 9 0 0 1 0 12"}
              opacity={waves >= n ? 1 : 0.2}
            />
          ))}
        </svg>
        {battery && (
          <span className={`status-battery ${battery.percent <= 20 && !battery.charging ? "low" : ""}`}>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <rect x="2" y="7" width="18" height="10" rx="3" className="stroke" />
              <rect
                x="4"
                y="9"
                width={Math.max(1.5, (battery.percent / 100) * 14)}
                height="6"
                rx="1.6"
                className="level"
              />
              {battery.charging && <path d="M12.5 8.5 9 12.6h2.6l-1 3.2 3.6-4.2h-2.6z" className="bolt" />}
            </svg>
            {battery.percent}%
          </span>
        )}
      </button>
      <button
        type="button"
        className="status-clock"
        title="Notificaciones y calendario"
        onClick={() => open("notifications")}
      >
        <span className="clock-time">
          {now.toLocaleTimeString("es", { hour: "2-digit", minute: "2-digit", hour12: !clock24 })}
        </span>
        <span className="clock-date">
          {now.toLocaleDateString("es", { day: "2-digit", month: "2-digit", year: "numeric" })}
        </span>
      </button>
    </motion.div>
  );
}

/** Tamaño según la distancia del cursor (magnificación tipo macOS). */
function useMagnify(mouseX: MotionValue<number>) {
  const ref = useRef<HTMLButtonElement>(null);
  const distance = useTransform(mouseX, (x) => {
    const rect = ref.current?.getBoundingClientRect();
    return rect ? x - (rect.left + rect.width / 2) : Infinity;
  });
  const target = useTransform(distance, [-RANGE, 0, RANGE], [BASE, MAX, BASE], { clamp: true });
  const size = useSpring(target, { stiffness: 420, damping: 28, mass: 0.4 });
  return { ref, size };
}

/** Sin la barra nativa no hay botón de Inicio: este lo reemplaza. */
function StartButton({ mouseX }: { mouseX: MotionValue<number> }) {
  const { ref, size } = useMagnify(mouseX);
  return (
    <motion.button
      ref={ref}
      className="item start"
      title="Inicio"
      aria-label="Abrir menú Inicio"
      style={{ width: size, height: size }}
      onClick={() => invoke("open_start_menu").catch(() => {})}
      whileTap={{ scale: 0.88 }}
    >
      <svg viewBox="0 0 22 22" aria-hidden="true">
        <rect x="1" y="1" width="9.4" height="9.4" rx="2" />
        <rect x="11.6" y="1" width="9.4" height="9.4" rx="2" />
        <rect x="1" y="11.6" width="9.4" height="9.4" rx="2" />
        <rect x="11.6" y="11.6" width="9.4" height="9.4" rx="2" />
      </svg>
    </motion.button>
  );
}

/** Acceso rápido (carpeta o papelera). */
function ExtraItem({ extra, mouseX }: { extra: Extra; mouseX: MotionValue<number> }) {
  const { ref, size } = useMagnify(mouseX);
  return (
    <motion.button
      ref={ref}
      layout
      className="item extra"
      title={extra.full ? `${extra.name} (con elementos)` : extra.name}
      style={{ width: size, height: size }}
      onClick={() => invoke("open_extra", { id: extra.id }).catch(() => {})}
      initial={{ opacity: 0, scale: 0.3 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.3 }}
      whileTap={{ scale: 0.88 }}
      transition={spring}
    >
      <span className="item-icon">
        {extra.icon ? (
          <img src={extra.icon} alt="" draggable={false} />
        ) : (
          <span className="fallback">{extra.name[0]}</span>
        )}
      </span>
    </motion.button>
  );
}

function DockItem({
  item,
  mouseX,
  previews,
  delay,
  onTogglePin,
}: {
  item: Item;
  mouseX: MotionValue<number>;
  previews: boolean;
  delay: number;
  onTogglePin: () => void;
}) {
  const { ref, size } = useMagnify(mouseX);
  const [bounce, setBounce] = useState(0);
  const [launching, setLaunching] = useState(false);
  const hoverTimer = useRef<number>(undefined);
  const running = item.windows.length > 0;
  const active = item.windows.some((w) => w.active);
  const canLaunch = !!item.path && !isUwpHost(item.path);

  const launch = () => {
    setBounce((b) => b + 1);
    setLaunching(true);
    invoke("launch_app", { path: item.path }).catch(() => {});
  };
  // Mientras la app arranca, su indicador «respira»; se detiene al aparecer su
  // ventana (o a los pocos segundos, si no llega a abrir ninguna).
  useEffect(() => {
    if (!launching) return;
    const t = window.setTimeout(() => setLaunching(false), running ? 600 : 6000);
    return () => window.clearTimeout(t);
  }, [launching, running]);

  const onClick = () => {
    window.clearTimeout(hoverTimer.current);
    invoke("hide_previews").catch(() => {});
    if (!running) return launch();
    openItem(item);
  };

  // Dejar el cursor quieto sobre el icono muestra miniaturas en vivo de sus ventanas.
  const onMouseEnter = () => {
    if (!previews || !running) return;
    hoverTimer.current = window.setTimeout(() => {
      const rect = ref.current?.getBoundingClientRect();
      if (!rect) return;
      invoke("show_previews", {
        dock: DOCK_LABEL,
        hwnds: item.windows.map((w) => w.hwnd),
        anchorX: rect.left,
        anchorW: rect.width,
      }).catch(() => {});
    }, 450);
  };
  const onMouseLeave = () => window.clearTimeout(hoverTimer.current);

  const closeAll = () => {
    for (const w of item.windows) invoke("close_window", { hwnd: w.hwnd }).catch(() => {});
  };

  // Clic central = cerrar la ventana activa de la app (o abrir otra si no hay).
  const onAuxClick = (e: MouseEvent) => {
    if (e.button !== 1) return;
    if (running) {
      const target = item.windows.find((w) => w.active) ?? item.windows[0];
      invoke("close_window", { hwnd: target.hwnd }).catch(() => {});
    } else if (canLaunch) launch();
  };

  // Menú contextual nativo: se dibuja fuera de la ventana, así no lo recorta el dock.
  const onContextMenu = async (e: MouseEvent) => {
    e.preventDefault();
    const entries = [
      ...item.windows.slice(0, 8).map((w) => ({
        id: `win-${w.hwnd}`,
        text: w.title.length > 48 ? `${w.title.slice(0, 47)}…` : w.title,
        action: () => invoke("activate_window", { hwnd: w.hwnd }).catch(() => {}),
      })),
      ...(running ? [{ item: "Separator" as const }] : []),
      ...(canLaunch
        ? [
            { id: "new", text: running ? "Abrir otra ventana" : `Abrir ${item.name}`, action: launch },
            { id: "pin", text: item.pinned ? "Desanclar del dock" : "Anclar al dock", action: onTogglePin },
          ]
        : []),
      ...(running
        ? [
            {
              id: "close",
              text: item.windows.length > 1 ? "Cerrar todas las ventanas" : "Cerrar ventana",
              action: closeAll,
            },
          ]
        : []),
    ];
    const menu = await Menu.new({ items: entries });
    await menu.popup();
  };

  const tooltip =
    item.windows.length === 1
      ? item.windows[0].title
      : item.windows.length > 1
        ? `${item.name} · ${item.windows.length} ventanas`
        : item.name;

  return (
    <motion.button
      ref={ref}
      layout
      className={`item ${active ? "active" : ""}`}
      title={tooltip}
      onClick={onClick}
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
      onAuxClick={onAuxClick}
      onContextMenu={onContextMenu}
      onMouseDown={(e) => e.button === 1 && e.preventDefault()}
      style={{ width: size, height: size }}
      initial={{ opacity: 0, scale: 0.3, y: 16 }}
      animate={{ opacity: 1, scale: 1, y: 0, transition: { ...spring, delay } }}
      exit={{ opacity: 0, scale: 0.3, y: 12 }}
      whileTap={{ scale: 0.88 }}
      transition={spring}
    >
      <motion.span
        key={bounce}
        className="item-icon"
        animate={bounce ? { scale: [1, 0.86, 1.04, 1] } : undefined}
        transition={{ duration: 0.45, ease: "easeOut" }}
      >
        {item.icon ? (
          <img src={item.icon} alt="" draggable={false} />
        ) : (
          <span className="fallback">{item.name.charAt(0).toUpperCase()}</span>
        )}
      </motion.span>
      {/* Indicador: una línea de acento bajo la app activa (se desliza de una a
          otra) y un punto por ventana abierta en las demás. */}
      <span className="ind">
        {active ? (
          <motion.span layoutId={`active-line-${DOCK_LABEL}`} className="ind-line" transition={spring} />
        ) : (
          item.windows
            .slice(0, 3)
            .map((w) => (
              <motion.span
                key={w.hwnd}
                className="ind-dot"
                initial={{ scale: 0, opacity: 0 }}
                animate={{ scale: 1, opacity: w.minimized ? 0.4 : 0.85 }}
                transition={spring}
              />
            ))
        )}
        {launching && !running && <span className="ind-dot launching" />}
      </span>
    </motion.button>
  );
}
