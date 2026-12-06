import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { AnimatePresence, MotionConfig, motion, useAnimate } from "motion/react";
import { invoke } from "@tauri-apps/api/core";
import type { Activity, MediaState } from "../shared/types";
import { Burst, RollingText, useArrivalPulse, useChargingFlash } from "./effects";
import { useLyrics, type Lyrics } from "./useLyrics";
import { useTauriEvent } from "../shared/useTauriEvent";
import { useAmbientColor } from "../shared/useAmbientColor";
import { useSettings } from "../shared/useSettings";
import { useActivities } from "./useActivities";
import { MediaCard, MediaCompact, MediaLive, MediaPlayer, useMedia } from "./Media";
import { formatClock, usePomodoro, type Pomodoro } from "./usePomodoro";
import { useSystem } from "./useSystem";
import { useShelf, useHud, useWeather, weatherInfo, type Hud } from "./useIslandData";
import { CalendarPanel } from "./panels/CalendarPanel";
import { ControlPanel } from "./panels/ControlPanel";
import { FilesPanel } from "./panels/FilesPanel";
import { TodayPanel, todayHeight } from "./panels/TodayPanel";
import { useTasks } from "./useTasks";
import { useDeviceAlerts, useFullscreen, useTuck, useLowBattery } from "./useAlerts";
import { SkyScene } from "./SkyScene";
import { TabScene } from "./TabScene";

type Mode = "compact" | "music" | "active" | "hud" | "charging" | "updating" | "expanded";
type Tab = "today" | "now" | "calendar" | "files" | "control";
/** Devuelve true si la acción se resolvió dentro del Island. */
type ActionHandler = (activityId: string, actionId: string) => boolean;

const TOP = 6;
const EXPANDED_W = 440;
const SAT_GAP = 8;
const CHROME_H = 14 + 32 + 12 + 16; // padding + pestañas + separación + padding
const UPDATE_BANNER_H = 46; // botón «Actualizar» bajo las pestañas
const PILLS: Record<Exclude<Mode, "expanded">, { w: number; h: number }> = {
  compact: { w: 196, h: 34 },
  music: { w: 320, h: 38 },
  active: { w: 320, h: 40 },
  hud: { w: 250, h: 38 },
  charging: { w: 236, h: 38 },
  updating: { w: 340, h: 60 },
};

/** Actividad propia de la app que anuncia (y sigue) una actualización. */
const UPDATE_ID = "mareola-update";

/** Píldora de música con hora y batería (estilo «Live Activity», dos líneas). */
const LIVE_PILL = { w: 340, h: 52 };
/** Rayita del Island recogido y su zona sensible (px lógicos). */
const HANDLE_HIT_W = 120;
const HANDLE_HIT_H = 10;
const PLAYER_PILL = { w: 340, h: 54 };
/** Ancho de cada oreja cóncava de la forma «muesca». */
const EAR = 12;

// Física de resorte para la morfología.
const morph = { type: "spring", stiffness: 380, damping: 30, mass: 0.85 } as const;
const fade = {
  initial: { opacity: 0, filter: "blur(6px)", scale: 0.94 },
  animate: { opacity: 1, filter: "blur(0px)", scale: 1 },
  exit: { opacity: 0, filter: "blur(6px)", scale: 0.94 },
  transition: { duration: 0.2 },
};

const TABS: { id: Tab; label: string; icon: string }[] = [
  {
    id: "today",
    label: "Hoy",
    icon: "M12 4V2M12 22v-2M4.9 4.9 3.5 3.5M20.5 20.5l-1.4-1.4M4 12H2M22 12h-2M4.9 19.1l-1.4 1.4M20.5 3.5l-1.4 1.4M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0z",
  },
  {
    id: "now",
    label: "Música",
    icon: "M9 18V5l12-2v13M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0zm12-2a3 3 0 1 1-6 0 3 3 0 0 1 6 0z",
  },
  {
    id: "calendar",
    label: "Agenda",
    icon: "M7 3v3M17 3v3M4 9h16M5 5h14a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z",
  },
  { id: "files", label: "Archivos", icon: "M4 7a2 2 0 0 1 2-2h4l2 2h6a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z" },
  { id: "control", label: "Control", icon: "M4 7h10M18 7h2M4 17h2M10 17h10M16 4v6M8 14v6" },
];

/**
 * Hora actual. Cada cambio vuelve a dibujar el Island, así que solo avanza
 * cada segundo cuando hace falta (`seconds`: el reloj mundial de «Hoy");
 * el resto del tiempo, al cambiar de minuto.
 */
function useClock(seconds: boolean) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    let t = 0;
    const tick = () => {
      const d = new Date();
      setNow(d);
      const wait = seconds ? 1000 - d.getMilliseconds() : 60_000 - d.getSeconds() * 1000 - d.getMilliseconds();
      t = window.setTimeout(tick, wait + 15);
    };
    tick();
    return () => window.clearTimeout(t);
  }, [seconds]);
  return now;
}

/** El hover lo decide el backend (la ventana ignora el mouse fuera de la píldora). */
function useHover() {
  const [hover, setHover] = useState(false);
  const leaveTimer = useRef<number>(undefined);
  useTauriEvent<boolean>("island-hover", (inside) => {
    window.clearTimeout(leaveTimer.current);
    if (inside) setHover(true);
    else leaveTimer.current = window.setTimeout(() => setHover(false), 260);
  });
  return hover;
}

/** El Pomodoro se muestra en la píldora como una actividad más. */
function pomodoroActivities(p: Pomodoro): Activity[] {
  if (p.justFinished) {
    return [
      {
        id: "pomodoro-done",
        title: p.phase === "break" ? "¡Buen trabajo! Toca descansar" : "Descanso terminado",
        icon: p.phase === "break" ? "☕" : "◎",
        accent: "#f97316",
        priority: 50,
      },
    ];
  }
  if (!p.running) return [];
  return [
    {
      id: "pomodoro",
      title: `${p.phase === "focus" ? "Enfoque" : "Descanso"} · ${formatClock(p.remainingMs)}`,
      icon: p.phase === "focus" ? "◎" : "☕",
      accent: p.phase === "focus" ? "#f97316" : "#22c55e",
      progress: p.progress,
      priority: 1,
    },
  ];
}

export function Island() {
  const [settings] = useSettings();
  const external = useActivities();
  const media = useMedia();
  const system = useSystem();
  const pomodoro = usePomodoro();
  const tasks = useTasks();
  const fullscreen = useFullscreen();
  const tucked = useTuck();
  const deviceAlerts = useDeviceAlerts();
  const lowBattery = useLowBattery(system, settings.lowBattery);
  const [addingTask, setAddingTask] = useState(false);
  const hud = useHud();
  const weather = useWeather(settings);
  const shelf = useShelf();
  const hover = useHover();
  const [tab, setTab] = useState<Tab>("today");
  const now = useClock(hover && tab === "today");
  const lyrics = useLyrics(media, settings.lyrics);
  // Se recuerda si la letra estaba abierta.
  const [lyricsOpen, setLyricsOpenState] = useState(() => localStorage.getItem("mareola.lyricsOpen") === "1");
  const setLyricsOpen = (update: (open: boolean) => boolean) =>
    setLyricsOpenState((open) => {
      const next = update(open);
      localStorage.setItem("mareola.lyricsOpen", next ? "1" : "0");
      return next;
    });
  const showLyrics = lyricsOpen && !!lyrics;
  const ambient = useAmbientColor(settings.ambient ? media?.artwork : null, settings.accent);

  // Al arrastrar archivos encima, el Island se abre en "Archivos".
  useEffect(() => {
    if (shelf.dragging) setTab("files");
  }, [shelf.dragging]);

  const activities = useMemo(
    () =>
      [...deviceAlerts, ...lowBattery, ...tasks.reminders, ...pomodoroActivities(pomodoro), ...external].sort(
        (a, b) => (b.priority ?? 0) - (a.priority ?? 0),
      ),
    [pomodoro, external, tasks.reminders, deviceAlerts, lowBattery],
  );
  const top = activities[0];
  // Actualización: con botones es el anuncio; sin ellos, ya se está instalando.
  const update = activities.find((a) => a.id === UPDATE_ID);
  const offer = update?.actions?.length ? update : null;
  const updating = update && !offer ? update : null;
  // Abierto, el anuncio va en su propio botón de arriba: no se repite en la lista.
  const listed = useMemo(
    () => (offer ? activities.filter((a) => a.id !== UPDATE_ID) : activities),
    [activities, offer],
  );
  const pulse = useArrivalPulse(activities);
  const chargingFlash = useChargingFlash(system);

  // Orden de importancia: abierto > volumen/brillo > cargador > actividad urgente
  // > música > actividad > reposo.
  const urgent = top && (top.priority ?? 0) > 0;
  const mode: Mode = updating
    ? "updating"
    : hover || shelf.dragging
      ? "expanded"
      : hud
        ? "hud"
        : chargingFlash && system?.battery
          ? "charging"
          : urgent
            ? "active"
            : media?.playing
              ? "music"
              : top
                ? "active"
                : "compact";

  // Satélite: si hay dos cosas a la vez, la segunda sale en una burbuja al lado.
  const satellite: { kind: "activity"; activity: Activity } | { kind: "media"; media: MediaState } | null =
    mode === "music" && top
      ? { kind: "activity", activity: top }
      : mode === "active" && media?.playing
        ? { kind: "media", media }
        : null;

  // Rebote al llegar algo nuevo (además del destello).
  const [pillRef, animatePill] = useAnimate();
  useEffect(() => {
    if (!pulse || !pillRef.current || settings.motion === "reduced") return;
    animatePill(pillRef.current, { scale: [1, 1.07, 0.97, 1.01, 1] }, { duration: 0.6, ease: "easeOut" });
  }, [pulse, animatePill, pillRef, settings.motion]);

  const size = useMemo(() => {
    if (mode === "compact")
      return { w: PILLS.compact.w + (weather ? 52 : 0), h: PILLS.compact.h, r: PILLS.compact.h / 2 };
    if (mode === "music" && settings.musicStatus) {
      const pill = settings.musicLayout === "player" ? PLAYER_PILL : LIVE_PILL;
      return { ...pill, r: pill.h / 2 };
    }
    if (mode !== "expanded") return { ...PILLS[mode], r: PILLS[mode].h / 2 };
    const actionRows = (list: Activity[]) => list.reduce((n, a) => n + (a.actions?.length ? 34 : 0), 0);
    let content: number;
    if (tab === "today") content = todayHeight(tasks, addingTask);
    else if (tab === "calendar") content = 224;
    else if (tab === "control")
      content = 206; // volumen + brillo + mosaicos + medidores
    else if (tab === "files")
      content = shelf.items.length && !shelf.dragging ? Math.min(2, Math.ceil(shelf.items.length / 6)) * 66 + 34 : 110;
    else if (media) {
      // Con la letra abierta no caben actividades debajo.
      const shown = listed.slice(0, showLyrics ? 0 : 2);
      content = 156 + (showLyrics ? 160 : 0) + (shown.length ? 10 + shown.length * 46 + actionRows(shown) : 0);
    } else {
      const shown = listed.slice(0, 3);
      content = 48 + (shown.length ? shown.length * 46 + actionRows(shown) : 40);
    }
    return { w: EXPANDED_W, h: CHROME_H + content + (offer ? UPDATE_BANNER_H : 0), r: 32 };
  }, [
    mode,
    tab,
    media,
    listed,
    offer,
    weather,
    shelf.items.length,
    shelf.dragging,
    showLyrics,
    tasks,
    addingTask,
    settings.musicStatus,
    settings.musicLayout,
  ]);

  // Forma: píldora flotante, muesca pegada arriba o esquinas suaves.
  const shape = settings.islandShape;
  const pillTop = shape === "notch" ? 0 : TOP;
  const radius =
    shape === "squircle"
      ? Math.min(size.r, mode === "expanded" ? 20 : 11)
      : shape === "notch"
        ? Math.min(size.r, mode === "expanded" ? 22 : 14)
        : size.r;
  // La muesca se dibuja como una sola forma (clip-path) con orejas cóncavas a
  // los lados: así cualquier fondo (degradado, vidrio, aurora…) las cubre igual.
  const notched = shape === "notch";
  const pillW = size.w + (notched ? EAR * 2 : 0);

  // En pantalla completa, o si una ventana llega arriba (pestañas de Chrome…),
  // el Island se aparta hacia arriba. Sigue apareciendo el indicador de
  // volumen/brillo, y al llevar el cursor al borde de arriba se abre. Si solo se
  // apartó por una ventana, deja una rayita para encontrarlo.
  const hidden = (fullscreen || tucked) && mode !== "expanded" && mode !== "hud";
  const handle = hidden && !fullscreen;

  // Le dice al backend qué zona de la ventana debe capturar el mouse
  // (la píldora y, si está, el satélite a su derecha). Oculto, solo una franja
  // de 3 px en el borde superior para poder asomarlo; con la rayita, solo la
  // rayita, para no estorbar a las pestañas de al lado.
  const satExtra = satellite && !hidden ? SAT_GAP + size.h : 0;
  useEffect(() => {
    const margin = 8;
    const hit = handle
      ? { x: (window.innerWidth - HANDLE_HIT_W) / 2, y: 0, width: HANDLE_HIT_W, height: HANDLE_HIT_H }
      : {
          x: (window.innerWidth - pillW) / 2 - margin,
          y: 0,
          width: pillW + satExtra + margin * 2,
          height: hidden ? 3 : pillTop + size.h + margin,
        };
    invoke("set_island_hit_rect", hit).catch(() => {});
  }, [pillW, size.h, satExtra, pillTop, hidden, handle]);

  const time = now.toLocaleTimeString("es", { hour: "2-digit", minute: "2-digit", hour12: !settings.clock24 });
  const glowing = settings.ambient && (mode === "music" || (mode === "expanded" && tab === "now" && !!media));
  const wx = weather && weatherInfo(weather.code, weather.isDay);

  const style = settings.islandStyle;

  return (
    <MotionConfig reducedMotion={settings.motion === "reduced" ? "always" : "user"}>
      <div className="stage" data-style={style} data-shape={shape} style={{ "--ambient": ambient } as CSSProperties}>
        <motion.div
          className="tuck-handle"
          aria-hidden="true"
          initial={false}
          animate={{ opacity: handle ? 1 : 0, y: handle ? 0 : -8 }}
          transition={{ duration: 0.25 }}
        />
        <motion.div
          ref={pillRef}
          className={[
            "pill shine",
            notched && "notched",
            glowing && "glowing",
            shelf.dragging && "dropping",
            mode === "charging" && "is-charging",
            style === "neon" && "neon-edge",
            style === "holo" && "holo-edge",
            mode === "expanded" && "sky-mode",
            mode === "expanded" && `scene-${tab}`,
          ]
            .filter(Boolean)
            .join(" ")}
          style={{ top: pillTop }}
          initial={false}
          animate={{
            width: pillW,
            height: size.h,
            y: hidden ? -(size.h + pillTop + 12) : 0,
            opacity: hidden ? 0 : 1,
            borderTopLeftRadius: notched ? 0 : radius,
            borderTopRightRadius: notched ? 0 : radius,
            borderBottomLeftRadius: notched ? 0 : radius,
            borderBottomRightRadius: notched ? 0 : radius,
            "--r": `${radius}px`,
          }}
          transition={morph}
        >
          {style === "holo" && <div className="holo-sheen" aria-hidden="true" />}
          {style === "aurora" && (
            <div className="aurora" aria-hidden="true">
              <span />
              <span />
              <span />
            </div>
          )}
          {glowing && media?.artwork && <div className="ambient-wash" />}
          <AnimatePresence>
            {mode === "expanded" && (
              <motion.div
                key={`scene-${tab}`}
                className="sky-wrap"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.45 }}
              >
                {tab === "today" ? (
                  <SkyScene now={now} weather={weather} />
                ) : (
                  <TabScene tab={tab} media={media} pomodoro={pomodoro} dragging={shelf.dragging} />
                )}
              </motion.div>
            )}
          </AnimatePresence>
          {pulse && (
            <motion.div
              key={pulse.n}
              className="shimmer"
              style={{ "--flash": pulse.color } as CSSProperties}
              initial={{ x: "-100%" }}
              animate={{ x: "100%" }}
              transition={{ duration: 0.8, ease: "easeInOut" }}
            />
          )}
          <AnimatePresence mode="popLayout" initial={false}>
            {mode === "compact" && (
              <motion.div key="compact" className="row compact" {...fade}>
                {weather && wx && (
                  <span className="weather" title={`${wx.label} · ${settings.weatherCity}`}>
                    <span className="weather-icon">{wx.icon}</span>
                    {weather.temp}°
                  </span>
                )}
                <RollingText className="time" text={time} />
                {system?.battery ? <BatteryGlyph {...system.battery} /> : <span className="battery-spacer" />}
              </motion.div>
            )}

            {mode === "hud" && hud && (
              <motion.div key={`hud-${hud.kind}`} className={`row hud ${hud.kind}`} {...fade}>
                <HudGlyph hud={hud} />
                <div className="hud-track">
                  <motion.div
                    className="hud-fill"
                    initial={false}
                    animate={{ width: `${hud.muted ? 0 : hud.level * 100}%` }}
                    transition={{ type: "spring", stiffness: 600, damping: 40 }}
                  />
                </div>
                <span className="hud-value">{hud.muted ? "—" : Math.round(hud.level * 100)}</span>
              </motion.div>
            )}

            {mode === "charging" && system?.battery && (
              <motion.div key="charging" className="row charging" {...fade}>
                <span className="charge-cell">
                  <motion.span
                    className="charge-liquid"
                    initial={{ width: 0 }}
                    animate={{ width: `calc(${system.battery.percent}% - 4px)` }}
                    transition={{ type: "spring", stiffness: 120, damping: 18, delay: 0.15 }}
                  />
                </span>
                <span className="charge-text">
                  Cargando<small>{system.battery.percent}%</small>
                </span>
                <motion.svg
                  viewBox="0 0 24 24"
                  width="18"
                  height="18"
                  fill="var(--ok)"
                  initial={{ scale: 0, rotate: -40 }}
                  animate={{ scale: [0, 1.3, 1], rotate: 0 }}
                  transition={{ duration: 0.5, delay: 0.2 }}
                  aria-hidden="true"
                >
                  <path d="M13 2 4 14h7l-1 8 9-12h-7z" />
                </motion.svg>
              </motion.div>
            )}

            {mode === "music" && media && (
              <motion.div
                key={`music-${settings.musicStatus ? settings.musicLayout : "plain"}`}
                className={`row ${settings.musicStatus ? settings.musicLayout : ""}`}
                {...fade}
              >
                {settings.musicStatus && settings.musicLayout === "player" ? (
                  <MediaPlayer
                    media={media}
                    visualizer={settings.visualizer}
                    lyrics={settings.lyricsInPill ? lyrics : null}
                    time={<RollingText className="player-time" text={time} />}
                    battery={system?.battery ? <BatteryGlyph {...system.battery} /> : null}
                  />
                ) : settings.musicStatus ? (
                  <MediaLive
                    media={media}
                    visualizer={settings.visualizer}
                    lyrics={settings.lyricsInPill ? lyrics : null}
                    time={<RollingText className="live-time" text={time} />}
                    battery={system?.battery ? <BatteryGlyph {...system.battery} /> : null}
                  />
                ) : (
                  <MediaCompact
                    media={media}
                    visualizer={settings.visualizer}
                    lyrics={settings.lyricsInPill ? lyrics : null}
                  />
                )}
              </motion.div>
            )}

            {mode === "updating" && updating && (
              <motion.div key="updating" className="updating" {...fade}>
                <div className="updating-head">
                  <span className="updating-spinner" aria-hidden="true" />
                  <span className="updating-title">{updating.title}</span>
                  {updating.progress !== undefined && (
                    <span className="updating-pct">{Math.round(updating.progress * 100)}%</span>
                  )}
                </div>
                <div className={`updating-bar ${updating.progress === undefined ? "indeterminate" : ""}`}>
                  <motion.span
                    className="updating-fill"
                    initial={false}
                    animate={{ width: updating.progress === undefined ? "30%" : `${updating.progress * 100}%` }}
                    transition={{ duration: 0.3, ease: "easeOut" }}
                  />
                </div>
              </motion.div>
            )}

            {mode === "active" && top && (
              <motion.div key={`active-${top.id}`} className="row" {...fade}>
                {top.id === "pomodoro-done" && <Burst />}
                <ActivityIcon activity={top} live={top.progress !== undefined} />
                <span className="title">{top.title}</span>
                {top.progress !== undefined && <ProgressRing value={top.progress} color={top.accent} />}
                {activities.length > 1 && <span className="count">+{activities.length - 1}</span>}
              </motion.div>
            )}

            {mode === "expanded" && (
              <motion.div key="expanded" className="expanded" {...fade}>
                <div className="tabs" role="tablist">
                  {TABS.map((t) => (
                    <button
                      type="button"
                      key={t.id}
                      role="tab"
                      aria-selected={tab === t.id}
                      title={t.label}
                      aria-label={t.label}
                      className={tab === t.id ? "active" : ""}
                      onClick={() => setTab(t.id)}
                    >
                      {tab === t.id && (
                        <motion.span layoutId="tab-highlight" className="tab-highlight" transition={morph} />
                      )}
                      <svg aria-hidden="true" viewBox="0 0 24 24">
                        <path d={t.icon} />
                      </svg>
                      <AnimatePresence initial={false}>
                        {tab === t.id && (
                          <motion.span
                            className="tab-label"
                            initial={{ width: 0, opacity: 0 }}
                            animate={{ width: "auto", opacity: 1 }}
                            exit={{ width: 0, opacity: 0 }}
                            transition={morph}
                          >
                            {t.label}
                          </motion.span>
                        )}
                      </AnimatePresence>
                    </button>
                  ))}
                  <button
                    type="button"
                    className="gear"
                    aria-label="Ajustes"
                    title="Ajustes"
                    onClick={() => invoke("open_settings").catch(() => {})}
                  >
                    <svg aria-hidden="true" viewBox="0 0 24 24">
                      <path d="M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-2.8 1.2V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-2.8-1.2l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1A1.7 1.7 0 0 0 3.1 14H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.2-2.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1A1.7 1.7 0 0 0 10 3.1V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 2.8 1.2l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0 1.2 2.8H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
                    </svg>
                  </button>
                </div>

                {offer && (
                  <motion.button
                    type="button"
                    className="update-banner"
                    whileTap={{ scale: 0.98 }}
                    onClick={() =>
                      invoke("activity_action", {
                        activityId: UPDATE_ID,
                        actionId: offer.actions?.[0]?.id ?? "install",
                      }).catch(() => {})
                    }
                  >
                    <span className="update-banner-icon" aria-hidden="true">
                      ⬆
                    </span>
                    <span className="update-banner-text">{offer.title}</span>
                    <span className="update-banner-cta">{offer.actions?.[0]?.label ?? "Actualizar"}</span>
                  </motion.button>
                )}

                <AnimatePresence mode="popLayout" initial={false}>
                  <motion.div key={tab} className="panel" {...fade}>
                    {tab === "now" && (
                      <NowPanel
                        media={media}
                        lyrics={lyrics}
                        lyricsOpen={showLyrics}
                        onToggleLyrics={() => setLyricsOpen((o) => !o)}
                        visualizer={settings.visualizer}
                        activities={listed}
                        now={now}
                        time={time}
                        weather={wx && weather ? `${wx.icon} ${weather.temp}° · ${wx.label}` : null}
                        onAction={tasks.handleAction}
                      />
                    )}
                    {tab === "today" && (
                      <TodayPanel
                        now={now}
                        settings={settings}
                        weather={weather}
                        system={system}
                        pomodoro={pomodoro}
                        tasks={tasks}
                        adding={addingTask}
                        setAdding={setAddingTask}
                      />
                    )}
                    {tab === "calendar" && <CalendarPanel pomodoro={pomodoro} />}
                    {tab === "files" && <FilesPanel items={shelf.items} dragging={shelf.dragging} />}
                    {tab === "control" && <ControlPanel stats={system} />}
                  </motion.div>
                </AnimatePresence>
              </motion.div>
            )}
          </AnimatePresence>
        </motion.div>

        <AnimatePresence>
          {satellite && !hidden && (
            <Satellite
              key={satellite.kind}
              satellite={satellite}
              offset={pillW / 2 + SAT_GAP}
              size={size.h}
              top={shape === "notch" ? 4 : TOP}
              radius={shape === "squircle" ? 11 : size.h / 2}
              edge={style === "neon" ? "neon-edge" : style === "holo" ? "holo-edge" : ""}
            />
          )}
        </AnimatePresence>
      </div>
    </MotionConfig>
  );
}

/**
 * Burbuja que se desprende del Island cuando hay una segunda cosa en curso:
 * una actividad (con su anillo de progreso) o la música (carátula girando).
 */
/**
 * Batería al estilo de una barra de estado: el porcentaje va dentro del icono
 * y cambia de color donde lo cubre el relleno (una copia del número recortada
 * al ancho del relleno, con el color invertido).
 */
function BatteryGlyph({ percent, charging }: { percent: number; charging: boolean }) {
  const low = percent <= 20 && !charging;
  const fill = `${Math.max(10, Math.min(100, percent))}%`;
  return (
    <span
      className={["batt", low && "low", charging && "charging"].filter(Boolean).join(" ")}
      role="img"
      aria-label={`Batería ${percent}%${charging ? ", cargando" : ""}`}
    >
      <span className="batt-num">{percent}</span>
      <span className="batt-fill" style={{ width: fill }}>
        <span className="batt-num">{percent}</span>
      </span>
      {charging && (
        <svg className="batt-bolt" viewBox="0 0 10 14" aria-hidden="true">
          <path d="M6 0 0 8h4l-1 6 6-8H5z" />
        </svg>
      )}
    </span>
  );
}

function Satellite({
  satellite,
  offset,
  size,
  edge,
  top,
  radius,
}: {
  satellite: { kind: "activity"; activity: Activity } | { kind: "media"; media: MediaState };
  offset: number;
  size: number;
  edge: string;
  top: number;
  radius: number;
}) {
  const r = size / 2 - 2;
  const c = 2 * Math.PI * r;
  return (
    <motion.div
      className={`satellite shine ${edge}`}
      style={{ top, left: "50%", width: size, height: size, borderRadius: radius }}
      initial={{ x: offset - size * 0.9, scale: 0.3, opacity: 0 }}
      animate={{ x: offset, scale: 1, opacity: 1 }}
      exit={{ x: offset - size * 0.9, scale: 0.3, opacity: 0 }}
      transition={morph}
    >
      {satellite.kind === "media" ? (
        satellite.media.artwork ? (
          // Giro por CSS (en el compositor), no con motion: así no recalcula estilos en cada fotograma.
          <img className={satellite.media.playing ? "sat-spin" : undefined} src={satellite.media.artwork} alt="" />
        ) : (
          <span className="sat-icon">♪</span>
        )
      ) : (
        <>
          <span className="sat-icon" style={{ color: satellite.activity.accent ?? "var(--accent)" }}>
            {satellite.activity.icon ?? satellite.activity.title.charAt(0).toUpperCase()}
          </span>
          {satellite.activity.progress !== undefined && (
            <svg className="ring" viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
              <circle
                cx={size / 2}
                cy={size / 2}
                r={r}
                fill="none"
                stroke="rgb(127 127 127 / 0.25)"
                strokeWidth="2.5"
              />
              <motion.circle
                cx={size / 2}
                cy={size / 2}
                r={r}
                fill="none"
                stroke={satellite.activity.accent ?? "var(--accent)"}
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeDasharray={c}
                animate={{ strokeDashoffset: c * (1 - satellite.activity.progress) }}
                transition={morph}
                transform={`rotate(-90 ${size / 2} ${size / 2})`}
              />
            </svg>
          )}
        </>
      )}
    </motion.div>
  );
}

function HudGlyph({ hud }: { hud: Hud }) {
  if (hud.kind === "brightness") {
    // Sol cuyos rayos crecen con el brillo.
    const ray = 1.5 + hud.level * 2.5;
    return (
      <svg className="hud-icon sun" viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="12" cy="12" r="4" fill="currentColor" />
        {Array.from({ length: 8 }, (_, i) => {
          const a = (i * Math.PI) / 4;
          const [c, s] = [Math.cos(a), Math.sin(a)];
          return (
            <line
              key={i}
              x1={12 + c * 6.5}
              y1={12 + s * 6.5}
              x2={12 + c * (6.5 + ray)}
              y2={12 + s * (6.5 + ray)}
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
            />
          );
        })}
      </svg>
    );
  }
  const waves = hud.muted ? 0 : hud.level > 0.66 ? 3 : hud.level > 0.33 ? 2 : hud.level > 0 ? 1 : 0;
  return (
    <svg className="hud-icon" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M4 9h4l5-4v14l-5-4H4z" fill="currentColor" />
      {hud.muted && <path d="M16 9l5 5m0-5-5 5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />}
      {[1, 2, 3].map((n) => (
        <path
          key={n}
          d={n === 1 ? "M15.5 10a3 3 0 0 1 0 4" : n === 2 ? "M17.5 8a6 6 0 0 1 0 8" : "M19.5 6a9 9 0 0 1 0 12"}
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          fill="none"
          opacity={waves >= n ? 1 : 0.18}
        />
      ))}
    </svg>
  );
}

function NowPanel({
  media,
  lyrics,
  lyricsOpen,
  onToggleLyrics,
  visualizer,
  activities,
  now,
  time,
  weather,
  onAction,
}: {
  media: ReturnType<typeof useMedia>;
  lyrics: Lyrics | null;
  lyricsOpen: boolean;
  onToggleLyrics: () => void;
  visualizer: boolean;
  activities: Activity[];
  now: Date;
  time: string;
  weather: string | null;
  onAction: ActionHandler;
}) {
  if (media) {
    return (
      <>
        <MediaCard
          media={media}
          visualizer={visualizer}
          lyrics={lyrics}
          lyricsOpen={lyricsOpen}
          onToggleLyrics={onToggleLyrics}
        />
        {/* Con la letra abierta no caben actividades debajo (siguen en la píldora). */}
        {activities.length > 0 && !lyricsOpen && (
          <ul className="activity-list">
            {activities.slice(0, 2).map((a) => (
              <ActivityRow key={a.id} activity={a} onAction={onAction} />
            ))}
          </ul>
        )}
      </>
    );
  }
  return (
    <>
      <header className="now-header">
        <span className="date">{now.toLocaleDateString("es", { weekday: "long", day: "numeric", month: "long" })}</span>
        <span className="now-meta">{weather ?? time}</span>
      </header>
      {activities.length === 0 ? (
        <p className="empty">
          Todo tranquilo. Pon música, suelta archivos aquí o envía eventos a <code>127.0.0.1:47800</code>
        </p>
      ) : (
        <ul className="activity-list">
          {activities.slice(0, 3).map((a) => (
            <ActivityRow key={a.id} activity={a} onAction={onAction} />
          ))}
        </ul>
      )}
    </>
  );
}

function ActivityIcon({ activity, live = false }: { activity: Activity; live?: boolean }) {
  const accent = activity.accent ?? "var(--accent)";
  return (
    <span
      className={`icon ${live ? "live" : ""}`}
      style={{
        background: `color-mix(in srgb, ${accent} 22%, transparent)`,
        color: accent,
        boxShadow: `inset 0 0 0 1px color-mix(in srgb, ${accent} 35%, transparent)`,
      }}
    >
      {activity.icon ?? activity.title.charAt(0).toUpperCase()}
    </span>
  );
}

function ActivityRow({ activity, onAction }: { activity: Activity; onAction?: ActionHandler }) {
  const [sent, setSent] = useState<string | null>(null);
  const press = (actionId: string) => {
    setSent(actionId);
    // Acciones propias del Island (tareas); el resto va a la app que creó la actividad.
    if (!onAction?.(activity.id, actionId)) {
      invoke("activity_action", { activityId: activity.id, actionId }).catch(() => {});
    }
    window.setTimeout(() => setSent(null), 1200);
  };
  return (
    <motion.li layout transition={morph} className={activity.actions?.length ? "with-actions" : ""}>
      <div className="activity-main">
        <ActivityIcon activity={activity} />
        <div className="text">
          <span className="title">{activity.title}</span>
          {(activity.subtitle || activity.source) && (
            <span className="subtitle">{activity.subtitle ?? activity.source}</span>
          )}
          {activity.progress !== undefined && (
            <div className="bar">
              <motion.div
                className="fill"
                style={{ background: activity.accent ?? "var(--accent)" }}
                animate={{ width: `${activity.progress * 100}%` }}
                transition={morph}
              />
            </div>
          )}
        </div>
      </div>
      {activity.actions?.length ? (
        <div className="activity-actions">
          {activity.actions.map((a) => (
            <motion.button
              key={a.id}
              whileTap={{ scale: 0.92 }}
              onClick={() => press(a.id)}
              className={sent === a.id ? "sent" : ""}
            >
              {sent === a.id ? "✓" : a.label}
            </motion.button>
          ))}
        </div>
      ) : null}
    </motion.li>
  );
}

function ProgressRing({ value, color }: { value: number; color?: string }) {
  const r = 9;
  const c = 2 * Math.PI * r;
  return (
    <svg
      aria-hidden="true"
      className="ring"
      width="24"
      height="24"
      viewBox="0 0 24 24"
      aria-label={`${Math.round(value * 100)}%`}
    >
      <circle cx="12" cy="12" r={r} fill="none" stroke="rgb(127 127 127 / 0.25)" strokeWidth="3" />
      <motion.circle
        cx="12"
        cy="12"
        r={r}
        fill="none"
        stroke={color ?? "var(--accent)"}
        strokeWidth="3"
        strokeLinecap="round"
        strokeDasharray={c}
        animate={{ strokeDashoffset: c * (1 - value) }}
        transition={morph}
        transform="rotate(-90 12 12)"
      />
    </svg>
  );
}
