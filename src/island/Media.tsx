import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { AnimatePresence, motion, useIsPresent } from "motion/react";
import { invoke } from "@tauri-apps/api/core";
import type { MediaState } from "../shared/types";
import { useTauriEvent } from "../shared/useTauriEvent";
import { currentLine, LYRICS_LEAD_MS, type LyricLine, type Lyrics } from "./useLyrics";
import { subscribeFrame, subscribeLevels, useLevelsActive } from "./audioLevels";

const spring = { type: "spring", stiffness: 420, damping: 34 } as const;
const slide = {
  initial: { y: 12, opacity: 0, filter: "blur(4px)" },
  animate: { y: 0, opacity: 1, filter: "blur(0px)" },
  exit: { y: -12, opacity: 0, filter: "blur(4px)" },
  transition: { duration: 0.28, ease: [0.2, 0.8, 0.2, 1] },
} as const;

/** Lo que suena en Windows (Spotify, navegador, etc.), vía el proveedor SMTC. */
export function useMedia(): MediaState | null {
  const [media, setMedia] = useState<MediaState | null>(null);
  useEffect(() => {
    invoke<MediaState | null>("media_current")
      .then(setMedia)
      .catch(() => {});
  }, []);
  useTauriEvent<MediaState | null>("media-update", setMedia);
  return media;
}

/** Posición interpolada: las apps solo avisan al cambiar de estado, no cada segundo. */
export function usePosition(media: MediaState, tickMs = 500): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!media.playing) return;
    const t = window.setInterval(() => setNow(Date.now()), tickMs);
    return () => window.clearInterval(t);
  }, [media.playing, tickMs]);
  return positionAt(media, now);
}

function positionAt(media: MediaState, now: number) {
  const elapsed = media.playing ? Math.max(0, now - media.updatedAtMs) : 0;
  return Math.min(media.positionMs + elapsed, media.durationMs || Infinity);
}

/**
 * Avance (0..1) de la línea de la letra que suena. Cambia a cada fotograma,
 * así que no pasa por el estado de React: quien lo necesita (texto
 * deslizante, relleno karaoke, puntos) se suscribe y cambia su estilo.
 */
export interface LineDriver {
  subscribe(fn: (progress: number) => void): () => void;
}

/**
 * Sigue la letra: devuelve la línea actual (solo provoca un render al cambiar
 * de línea) y un `driver` con el avance dentro de la línea.
 */
function useLineTracker(media: MediaState, lines: LyricLine[] | null) {
  const [index, setIndex] = useState(-1);
  const driver = useMemo(() => {
    const fns = new Set<(p: number) => void>();
    let progress = 0;
    return {
      set(p: number) {
        // Sin cambio visible, nada que repintar.
        if (Math.abs(p - progress) < 0.0005) return;
        progress = p;
        for (const fn of fns) fn(p);
      },
      subscribe(fn: (p: number) => void) {
        fns.add(fn);
        fn(progress);
        return () => {
          fns.delete(fn);
        };
      },
    };
  }, []);

  useEffect(() => {
    if (!lines?.length) {
      setIndex(-1);
      return;
    }
    const tick = () => {
      const line = currentLine(lines, positionAt(media, Date.now()) + LYRICS_LEAD_MS);
      setIndex(line.index);
      driver.set(line.progress);
    };
    tick();
    // En pausa basta con calcularlo una vez. Sonando, con el reloj común (~30/s,
    // a la par que las barras) y no en cada fotograma de la pantalla.
    if (!media.playing) return;
    return subscribeFrame(tick);
  }, [media, lines, driver]);

  return { index, driver: driver as LineDriver };
}

/**
 * Texto tipo letrero LED: si no cabe, se desliza hacia la izquierda.
 * - Con `driver` (avance de la línea de la letra) el desplazamiento va al
 *   ritmo de la canción: espera un momento, recorre el texto y termina justo
 *   antes de la línea siguiente. En pausa se queda quieto.
 * - Sin `driver` (título), pasa en bucle continuo.
 * - `fill`: además, el texto se llena de color según avanza (karaoke).
 */
export function Marquee({
  text,
  driver,
  fill = false,
  innerClassName,
}: {
  text: string;
  driver?: LineDriver;
  fill?: boolean;
  innerClassName?: string;
}) {
  const box = useRef<HTMLSpanElement>(null);
  const inner = useRef<HTMLSpanElement>(null);
  const [size, setSize] = useState({ overflow: 0, width: 0 });

  // biome-ignore lint/correctness/useExhaustiveDependencies: hay que volver a medir cuando cambia el texto.
  useLayoutEffect(() => {
    const measure = () => {
      if (!box.current || !inner.current) return;
      const width = inner.current.scrollWidth;
      setSize({ overflow: Math.max(0, Math.ceil(width - box.current.clientWidth)), width });
    };
    measure();
    const ro = new ResizeObserver(measure);
    if (box.current) ro.observe(box.current);
    return () => ro.disconnect();
  }, [text]);

  const { overflow, width } = size;
  const moving = overflow > 2;
  const loop = moving && !driver;
  // Una línea que se está yendo (animación de salida) se queda donde estaba
  // en vez de seguir el avance de la línea nueva.
  const present = useIsPresent();

  // Con la letra: desplazamiento y relleno se aplican directamente al texto.
  useEffect(() => {
    const el = inner.current;
    const b = box.current;
    if (!driver || !present || !el || !b) return;
    return driver.subscribe((p) => {
      // Espera el 12 % de la línea, se desliza hasta el 85 % y se queda al final.
      const t = Math.min(1, Math.max(0, (p - 0.12) / 0.73));
      if (moving) {
        const eased = t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
        el.style.transform = `translateX(${(-(overflow + 6) * eased).toFixed(1)}px)`;
      }
      b.classList.toggle("mid", moving && t > 0 && t < 1);
      b.classList.toggle("at-end", moving && t >= 1);
      if (fill) el.style.setProperty("--p", `${(p * 100).toFixed(1)}%`);
    });
  }, [driver, present, moving, overflow, fill]);

  if (loop) {
    // Bucle: dos copias seguidas; al llegar a la segunda se reinicia sin salto.
    const GAP = 48;
    const distance = width + GAP;
    return (
      <span ref={box} className="marquee scrolling">
        <span
          className="marquee-loop"
          style={{ "--d": `${-distance}px`, animationDuration: `${Math.max(6, distance / 32)}s` } as CSSProperties}
        >
          <span ref={inner} className={innerClassName}>
            {text}
          </span>
          <span className={innerClassName} style={{ marginLeft: GAP }} aria-hidden="true">
            {text}
          </span>
        </span>
      </span>
    );
  }

  return (
    <span ref={box} className={`marquee ${moving ? "scrolling" : ""}`}>
      <span ref={inner} className={innerClassName}>
        {text}
      </span>
    </span>
  );
}

function formatTime(ms: number) {
  const s = Math.floor(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** "Spotify.exe" → "Spotify", "Microsoft.ZuneMusic_8wek…!Microsoft.ZuneMusic" → "ZuneMusic". */
function sourceName(source: string) {
  const app = (source.split("!").pop() ?? source).replace(/\.exe$/i, "");
  return app.split(".").pop() ?? app;
}

/** Carátula; al cambiar de canción gira como una tarjeta (giro 3D). */
function Artwork({ media, size, radius, glow }: { media: MediaState; size: number; radius: number; glow?: boolean }) {
  return (
    <span
      className={`artwork-wrap ${glow ? "glow" : ""}`}
      style={{ width: size, height: size, borderRadius: radius, perspective: 400 }}
    >
      <AnimatePresence mode="popLayout" initial={false}>
        {media.artwork ? (
          <motion.img
            key={media.artwork.slice(-48)}
            className="artwork"
            src={media.artwork}
            alt=""
            style={{ borderRadius: radius }}
            initial={{ opacity: 0, rotateY: 90, scale: 0.9 }}
            animate={{ opacity: 1, rotateY: 0, scale: 1 }}
            exit={{ opacity: 0, rotateY: -90, scale: 0.9 }}
            transition={{ type: "spring", stiffness: 260, damping: 24 }}
          />
        ) : (
          <span className="artwork placeholder" style={{ borderRadius: radius }}>
            ♪
          </span>
        )}
      </AnimatePresence>
    </span>
  );
}

/**
 * Barras con el color de la carátula. Con `visualizer` (audio real del sistema)
 * siguen al sonido; sin ellos, usan una animación de reserva.
 */
export function Bars({
  playing,
  visualizer = false,
  max = 15,
}: {
  playing: boolean;
  visualizer?: boolean;
  max?: number;
}) {
  const live = useLevelsActive(visualizer) && playing;
  const refs = useRef<(HTMLSpanElement | null)[]>([]);

  // Con audio real, cada barra cambia su escala directamente (sin pasar por React).
  useEffect(() => {
    if (!live) return;
    const stop = subscribeLevels((levels) => {
      refs.current.forEach((el, i) => {
        if (el) el.style.transform = `scaleY(${(3 + (levels[i] ?? 0) * (max - 3)) / max})`;
      });
    });
    return () => {
      stop();
      for (const el of refs.current) el?.style.removeProperty("transform");
    };
  }, [live, max]);

  return (
    <span
      className={`bars ${playing && !live ? "playing" : ""} ${live ? "live" : ""}`}
      style={{ "--max": max } as CSSProperties}
      aria-hidden="true"
    >
      {[0, 1, 2, 3, 4].map((i) => (
        <span
          key={i}
          ref={(el) => {
            refs.current[i] = el;
          }}
          style={live ? undefined : { animationDelay: `${i * -0.19}s`, animationDuration: `${0.7 + (i % 3) * 0.17}s` }}
        />
      ))}
    </span>
  );
}

/**
 * Texto que entra desde abajo al cambiar (título o línea de la letra) y, si
 * no cabe, se desliza como un letrero.
 */
function SlideText({ text, className, driver }: { text: string; className: string; driver?: LineDriver }) {
  return (
    <span className={`slide-text ${className}`}>
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.span key={text} {...slide}>
          <Marquee
            text={text}
            driver={driver}
            innerClassName={className.includes("lyric") ? "lyric-fill" : undefined}
          />
        </motion.span>
      </AnimatePresence>
    </span>
  );
}

/** Líneas de la letra sincronizada (o null si no hay). */
function syncedLines(lyrics: Lyrics | null | undefined): LyricLine[] | null {
  return lyrics?.status === "found" && lyrics.synced ? lyrics.lines : null;
}

/** Línea de la letra que suena ahora (o null si no hay letra sincronizada). */
function useCurrentLyric(media: MediaState, lyrics: Lyrics | null | undefined) {
  const lines = syncedLines(lyrics);
  const { index, driver } = useLineTracker(media, lines);
  if (!lines || index < 0) return null;
  return { text: lines[index]?.text || "♪", driver };
}

/** Píldora: carátula + título (o la línea de la letra) + barras. */
export function MediaCompact({
  media,
  visualizer = false,
  lyrics,
}: {
  media: MediaState;
  visualizer?: boolean;
  lyrics?: Lyrics | null;
}) {
  const lyric = useCurrentLyric(media, lyrics);
  return (
    <>
      <Artwork media={media} size={24} radius={7} glow />
      <SlideText className={`title ${lyric ? "lyric" : ""}`} text={lyric?.text ?? media.title} driver={lyric?.driver} />
      <Bars playing={media.playing} visualizer={visualizer} />
    </>
  );
}

/**
 * Píldora de música estilo «Live Activity»: carátula grande a la izquierda;
 * arriba el título (o la línea de la letra) y las barras; abajo, más pequeño,
 * la hora y el artista, con la batería alineada bajo las barras.
 */
export function MediaLive({
  media,
  visualizer = false,
  lyrics,
  time,
  battery,
}: {
  media: MediaState;
  visualizer?: boolean;
  lyrics?: Lyrics | null;
  /** La hora (ya con su animación). */
  time: ReactNode;
  /** Icono de batería, o null si el equipo no tiene. */
  battery: ReactNode;
}) {
  const lyric = useCurrentLyric(media, lyrics);
  return (
    <>
      <Artwork media={media} size={34} radius={10} glow />
      <span className="live-text">
        <span className="live-top">
          <SlideText
            className={`title live-title ${lyric ? "lyric" : ""}`}
            text={lyric?.text ?? media.title}
            driver={lyric?.driver}
          />
          <Bars playing={media.playing} visualizer={visualizer} max={13} />
        </span>
        <span className="live-meta">
          {time}
          {media.artist && (
            <>
              <span className="live-dot" aria-hidden="true">
                ·
              </span>
              <span className="live-artist">{media.artist}</span>
            </>
          )}
          {battery}
        </span>
      </span>
    </>
  );
}

/**
 * Píldora de música estilo «reproductor» (como el Ahora suena de la pantalla
 * bloqueada): carátula, título y artista; a la derecha la hora sobre la
 * batería; abajo, de lado a lado, una barra fina con el avance de la canción.
 */
export function MediaPlayer({
  media,
  visualizer = false,
  lyrics,
  time,
  battery,
}: {
  media: MediaState;
  visualizer?: boolean;
  lyrics?: Lyrics | null;
  time: ReactNode;
  battery: ReactNode;
}) {
  const lyric = useCurrentLyric(media, lyrics);
  return (
    <>
      <Artwork media={media} size={36} radius={10} glow />
      <span className="player-text">
        <SlideText
          className={`title player-title ${lyric ? "lyric" : ""}`}
          text={lyric?.text ?? media.title}
          driver={lyric?.driver}
        />
        <span className="player-artist">
          <Bars playing={media.playing} visualizer={visualizer} max={10} />
          <span className="player-artist-name">{media.artist || sourceName(media.source)}</span>
        </span>
      </span>
      <span className="player-status">
        {time}
        {battery}
      </span>
      <PillProgress media={media} />
    </>
  );
}

/** Barra fina al pie de la píldora. Va aparte porque cambia cada segundo. */
function PillProgress({ media }: { media: MediaState }) {
  const position = usePosition(media, 1000);
  const progress = media.durationMs > 0 ? Math.min(1, position / media.durationMs) : 0;
  if (media.durationMs <= 0) return null;
  return (
    <span className={`pill-progress ${media.playing ? "" : "paused"}`} aria-hidden="true">
      <span className="pill-progress-fill" style={{ transform: `scaleX(${progress})` }} />
    </span>
  );
}

/**
 * Barra de progreso en forma de onda: la parte ya reproducida ondula mientras
 * suena y se aplana en pausa.
 */
function WaveProgress({ progress, playing }: { progress: number; playing: boolean }) {
  const path = useMemo(() => {
    let d = "M0 5";
    for (let x = 0; x < 1200; x += 20) d += ` q5 -4 10 0 t10 0`;
    return d;
  }, []);
  return (
    <div className="wave-track">
      <motion.div className="wave-played" animate={{ width: `${progress * 100}%` }} transition={spring}>
        <svg
          className={`wave ${playing ? "moving" : ""}`}
          width="1200"
          height="10"
          viewBox="0 0 1200 10"
          aria-hidden="true"
        >
          <path d={path} />
        </svg>
      </motion.div>
      <motion.span className="wave-knob" animate={{ left: `${progress * 100}%` }} transition={spring} />
    </div>
  );
}

/** Pausa instrumental: tres puntos que se encienden mientras dura. */
function LyricDots({ driver }: { driver?: LineDriver }) {
  const refs = useRef<(HTMLElement | null)[]>([]);
  useEffect(() => {
    if (!driver) return;
    return driver.subscribe((p) => {
      refs.current.forEach((el, i) => {
        if (el) el.style.opacity = String(0.25 + 0.75 * Math.min(1, Math.max(0, p * 3 - i)));
      });
    });
  }, [driver]);
  return (
    <span className={`lyric-dots ${driver ? "now" : ""}`} role="img" aria-label="Instrumental">
      {[0, 1, 2].map((i) => (
        <i
          key={i}
          ref={(el) => {
            refs.current[i] = el;
          }}
        />
      ))}
    </span>
  );
}

/** Altura de cada línea de la letra sincronizada (px). */
const LINE = 30;
/** Antes de la primera línea, si la intro es larga, se muestran los puntos. */
const INTRO_MIN_MS = 2500;

/**
 * Letra sincronizada: la línea que suena va en el centro, se "llena" de color
 * mientras se canta y, si es larga, se desliza como un letrero. Al pulsar una
 * línea, la canción salta a ese momento.
 */
const LyricsView = memo(function LyricsView({ media, lyrics }: { media: MediaState; lyrics: Lyrics }) {
  if (lyrics.status === "loading") {
    return (
      <div className="lyrics state">
        <span className="lyrics-dots">
          <i />
          <i />
          <i />
        </span>{" "}
        Buscando la letra…
      </div>
    );
  }
  if (lyrics.status === "none") {
    return <div className="lyrics state">No se encontró letra para esta canción.</div>;
  }
  if (!lyrics.synced) {
    return (
      <div className="lyrics plain">
        {lyrics.lines.map((l, i) => (
          <p key={i}>{l.text || " "}</p>
        ))}
      </div>
    );
  }

  return <SyncedLyrics media={media} lines={lyrics.lines} />;
});

const seek = (t: number) => invoke("media_seek", { positionMs: Math.max(0, t) }).catch(() => {});

/** Solo se vuelve a dibujar al cambiar de línea; el resto va por el `driver`. */
function SyncedLyrics({ media, lines: raw }: { media: MediaState; lines: LyricLine[] }) {
  // Intro larga: una "línea" vacía al principio para mostrar los puntos.
  const lines = useMemo(() => (raw.length && raw[0].t > INTRO_MIN_MS ? [{ t: 0, text: "" }, ...raw] : raw), [raw]);
  const { index, driver } = useLineTracker(media, lines);

  return (
    <div className="lyrics synced">
      <motion.div
        className="lyrics-scroll"
        animate={{ y: LINE * 2 - Math.max(index, 0) * LINE }}
        transition={{ type: "spring", stiffness: 160, damping: 24 }}
      >
        {lines.map((l, i) => {
          const d = i - index;
          const isNow = d === 0;
          return (
            <motion.p
              key={i}
              className={isNow ? "now" : d < 0 ? "past" : "future"}
              animate={{
                opacity: isNow ? 1 : Math.max(0.16, (d < 0 ? 0.42 : 0.6) - (Math.abs(d) - 1) * 0.15),
                scale: isNow ? 1 : 0.94,
              }}
              transition={{ duration: 0.35 }}
              onClick={() => seek(l.t)}
            >
              {!l.text ? (
                <LyricDots driver={isNow ? driver : undefined} />
              ) : isNow ? (
                <Marquee text={l.text} driver={driver} fill innerClassName="karaoke" />
              ) : (
                <span className="lyric-text">{l.text}</span>
              )}
            </motion.p>
          );
        })}
      </motion.div>
    </div>
  );
}

/**
 * Tiempo y barra de progreso. Es lo único que cambia cada medio segundo, así
 * que va aparte: el resto de la tarjeta no se vuelve a dibujar.
 */
function ProgressRow({ media }: { media: MediaState }) {
  const position = usePosition(media);
  const progress = media.durationMs > 0 ? position / media.durationMs : 0;
  return (
    <div className="media-progress">
      <span>{formatTime(position)}</span>
      <WaveProgress progress={progress} playing={media.playing} />
      <span>-{formatTime(Math.max(0, media.durationMs - position))}</span>
    </div>
  );
}

/** Tarjeta completa con controles (Island expandido). */
export function MediaCard({
  media,
  visualizer = false,
  lyrics,
  lyricsOpen = false,
  onToggleLyrics,
}: {
  media: MediaState;
  visualizer?: boolean;
  lyrics?: Lyrics | null;
  lyricsOpen?: boolean;
  onToggleLyrics?: () => void;
}) {
  const call = (cmd: string) => () => invoke(cmd).catch(() => {});
  const hasLyrics = lyrics && lyrics.status !== "none";

  return (
    <div className="media-card">
      <div className="media-top">
        <Artwork media={media} size={60} radius={14} glow />
        <div className="text">
          <SlideText className="title" text={media.title} />
          <span className="subtitle">{media.artist || media.album}</span>
          <span className="source">
            <Bars playing={media.playing} visualizer={visualizer} max={10} /> {sourceName(media.source)}
          </span>
        </div>
        {lyrics && onToggleLyrics && (
          <motion.button
            className={`lyrics-toggle ${lyricsOpen ? "on" : ""}`}
            whileTap={{ scale: 0.88 }}
            onClick={onToggleLyrics}
            disabled={!hasLyrics && !lyricsOpen}
            aria-pressed={lyricsOpen}
            title={hasLyrics ? "Letra" : "Sin letra"}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M4 6h11M4 10h11M4 14h7" />
              <circle cx="17.5" cy="16.5" r="2.5" />
              <path d="M20 16.5V7l-3 1" />
            </svg>
          </motion.button>
        )}
      </div>

      <AnimatePresence initial={false}>
        {lyricsOpen && lyrics && (
          <motion.div
            key="lyrics"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 150 }}
            exit={{ opacity: 0, height: 0 }}
            transition={spring}
            style={{ overflow: "hidden" }}
          >
            <LyricsView media={media} lyrics={lyrics} />
          </motion.div>
        )}
      </AnimatePresence>

      <div className="media-bottom">
        {media.durationMs > 0 && <ProgressRow media={media} />}
        <div className="controls">
          <motion.button
            whileTap={{ scale: 0.85 }}
            aria-label="Anterior"
            disabled={!media.canPrevious}
            onClick={call("media_previous")}
          >
            <svg aria-hidden="true" viewBox="0 0 24 24">
              <path d="M6 5h2v14H6zM20 5v14L9 12z" />
            </svg>
          </motion.button>
          <motion.button
            whileTap={{ scale: 0.85 }}
            className="play"
            aria-label={media.playing ? "Pausar" : "Reproducir"}
            onClick={call("media_toggle")}
          >
            <AnimatePresence mode="popLayout" initial={false}>
              <motion.svg
                key={media.playing ? "pause" : "play"}
                viewBox="0 0 24 24"
                initial={{ scale: 0.4, opacity: 0, rotate: -30 }}
                animate={{ scale: 1, opacity: 1, rotate: 0 }}
                exit={{ scale: 0.4, opacity: 0, rotate: 30 }}
                transition={spring}
              >
                {media.playing ? <path d="M6 5h4v14H6zM14 5h4v14h-4z" /> : <path d="M7 4v16l13-8z" />}
              </motion.svg>
            </AnimatePresence>
          </motion.button>
          <motion.button
            whileTap={{ scale: 0.85 }}
            aria-label="Siguiente"
            disabled={!media.canNext}
            onClick={call("media_next")}
          >
            <svg aria-hidden="true" viewBox="0 0 24 24">
              <path d="M16 5h2v14h-2zM4 5v14l11-7z" />
            </svg>
          </motion.button>
        </div>
      </div>
    </div>
  );
}
