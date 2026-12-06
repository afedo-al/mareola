import { useEffect, useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "motion/react";
import { invoke } from "@tauri-apps/api/core";
import { getVersion } from "@tauri-apps/api/app";
import { useSettings, type Settings, type WidgetKind } from "../shared/useSettings";

type Section = "general" | "island" | "dock" | "about";

const SECTIONS: { id: Section; label: string; icon: string }[] = [
  {
    id: "general",
    label: "General",
    icon: "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-2.8 1.2V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-2.8-1.2l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1A1.7 1.7 0 0 0 3.1 14H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.2-2.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1A1.7 1.7 0 0 0 10 3.1V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 2.8 1.2l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0 1.2 2.8H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z",
  },
  { id: "island", label: "Island", icon: "M7 4h10a4 4 0 0 1 0 8H7a4 4 0 0 1 0-8zM5 17h14M8 20h8" },
  { id: "dock", label: "Dock", icon: "M3 16h18v4H3zM6 12h3v4H6zM10.5 9h3v7h-3zM15 11h3v5h-3z" },
  { id: "about", label: "Acerca de", icon: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 11v5M12 8h.01" },
];

const ACCENTS = ["#6e8bff", "#a78bfa", "#f472b6", "#fb7185", "#fb923c", "#facc15", "#34d399", "#22d3ee"];

export function SettingsApp() {
  const [settings, update] = useSettings();
  const [section, setSection] = useState<Section>("general");

  return (
    <div className="settings">
      <aside>
        <div className="brand">
          <span className="logo-mark" aria-hidden="true" />
          <span>Mareola</span>
        </div>
        <nav>
          {SECTIONS.map((s) => (
            <button
              type="button"
              key={s.id}
              className={section === s.id ? "active" : ""}
              onClick={() => setSection(s.id)}
            >
              {section === s.id && <motion.span layoutId="nav-highlight" className="nav-highlight" />}
              <svg aria-hidden="true" viewBox="0 0 24 24">
                <path d={s.icon} />
              </svg>
              <span>{s.label}</span>
            </button>
          ))}
        </nav>
        <p className="footnote">Los cambios se aplican al momento.</p>
      </aside>

      <main>
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={section}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.16 }}
          >
            {section === "general" && <General s={settings} update={update} />}
            {section === "island" && <IslandSection s={settings} update={update} />}
            {section === "dock" && <DockSection s={settings} update={update} />}
            {section === "about" && <AboutSection />}
          </motion.div>
        </AnimatePresence>
      </main>
    </div>
  );
}

type Props = { s: Settings; update: (p: Partial<Settings>) => void };

function General({ s, update }: Props) {
  return (
    <>
      <PageHeader title="General" subtitle="Qué se muestra, apariencia e inicio." />
      <Group title="Qué usar">
        <Row label="Mostrar" hint="Qué se ve en tu escritorio.">
          <Segmented
            value={s.components}
            options={[
              ["both", "Island y dock"],
              ["island", "Solo Island"],
              ["dock", "Solo dock"],
            ]}
            onChange={(components) => update({ components })}
          />
        </Row>
      </Group>
      <Group title="Apariencia">
        <Row label="Tema" hint="Automático sigue el modo claro/oscuro de Windows.">
          <Segmented
            value={s.theme}
            options={[
              ["dark", "Oscuro"],
              ["light", "Claro"],
              ["auto", "Automático"],
            ]}
            onChange={(theme) => update({ theme })}
          />
        </Row>
        <Row label="Color de acento">
          <div className="swatches">
            {ACCENTS.map((c) => (
              <button
                type="button"
                key={c}
                className={`swatch ${s.accent === c ? "on" : ""}`}
                style={{ background: c }}
                aria-label={`Acento ${c}`}
                onClick={() => update({ accent: c })}
              />
            ))}
            <label className="swatch custom" title="Color personalizado">
              <input type="color" value={s.accent} onChange={(e) => update({ accent: e.target.value })} />
            </label>
          </div>
        </Row>
        <Row label="Animaciones" hint="Reducidas: sin rebotes, giros ni destellos.">
          <Segmented
            value={s.motion}
            options={[
              ["full", "Completas"],
              ["reduced", "Reducidas"],
            ]}
            onChange={(motion) => update({ motion })}
          />
        </Row>
        <Row label="Reloj de 24 horas">
          <Toggle on={s.clock24} onChange={(clock24) => update({ clock24 })} />
        </Row>
      </Group>
      <Group title="Inicio">
        <Row label="Abrir al iniciar Windows" hint="El Island y el dock estarán listos al encender el equipo.">
          <Toggle on={s.autostart} onChange={(autostart) => update({ autostart })} />
        </Row>
        <Row label="Bienvenida" hint="Vuelve a ver la presentación y las opciones iniciales.">
          <button type="button" className="plain-button" onClick={() => invoke("open_welcome").catch(() => {})}>
            Abrir
          </button>
        </Row>
      </Group>
    </>
  );
}

function AboutSection() {
  const [version, setVersion] = useState("");
  useEffect(() => {
    getVersion()
      .then(setVersion)
      .catch(() => {});
  }, []);
  return (
    <>
      <PageHeader title="Acerca de" subtitle="Versión, actualizaciones y créditos." />
      <div className="about-hero">
        <span className="logo-mark large" aria-hidden="true" />
        <div>
          <strong>Mareola</strong>
          <span>{version ? `Versión ${version}` : " "}</span>
        </div>
      </div>
      <Group title="Actualizaciones">
        <UpdateRow />
      </Group>
      <Group title="Créditos">
        <Row
          label="Datos del clima: Open-Meteo.com"
          hint="Con licencia CC BY 4.0; Mareola los redondea y resume. Búsqueda de ciudades con datos de GeoNames."
        >
          <span className="credit-links">
            <button type="button" className="plain-button" onClick={() => openCredit("open-meteo")}>
              Open-Meteo
            </button>
            <button type="button" className="plain-button" onClick={() => openCredit("cc-by")}>
              Licencia
            </button>
          </span>
        </Row>
        <Row
          label="Software de terceros"
          hint="Las licencias de las librerías están en THIRD-PARTY-LICENSES.txt, en la carpeta donde se instala Mareola."
        >
          {null}
        </Row>
      </Group>
    </>
  );
}

function PageHeader({ title, subtitle }: { title: string; subtitle: string }) {
  return (
    <header className="page-header">
      <h1>{title}</h1>
      <p>{subtitle}</p>
    </header>
  );
}

/** Tarjetas con una miniatura animada de cada estilo. */
function StylePicker<T extends string>({
  value,
  onChange,
  options,
  kind,
}: {
  value: T;
  onChange: (v: T) => void;
  options: [T, string, string][];
  kind: "island" | "dock" | "shape" | "docklayout";
}) {
  return (
    <div className="style-grid" role="radiogroup">
      {options.map(([id, label, hint]) => (
        <button
          type="button"
          key={id}
          role="radio"
          aria-checked={value === id}
          className={`style-card ${value === id ? "on" : ""}`}
          onClick={() => onChange(id)}
        >
          <span
            className={`mini ${kind === "shape" ? "island shape" : kind === "docklayout" ? "dock layout" : kind}`}
            data-style={kind === "shape" || kind === "docklayout" ? undefined : id}
            data-shape={kind === "shape" ? id : undefined}
            data-layout={kind === "docklayout" ? id : undefined}
          >
            {kind === "docklayout" ? (
              id === "split" ? (
                <span className="mini-caps">
                  <span className="mini-dock cap">
                    <span className="mini-icon" />
                  </span>
                  <span className="mini-dock cap">
                    {[0, 1, 2].map((i) => (
                      <span key={i} className="mini-icon" />
                    ))}
                  </span>
                  <span className="mini-dock cap">
                    <span className="mini-icon" />
                  </span>
                </span>
              ) : (
                <span className={`mini-dock ${id === "full" ? "wide" : ""}`}>
                  {[0, 1, 2, 3, 4].map((i) => (
                    <span key={i} className="mini-icon" style={{ animationDelay: `${i * 0.12}s` }} />
                  ))}
                </span>
              )
            ) : kind === "shape" ? (
              <>
                {id === "notch" && <span className="mini-edge" />}
                <span className="mini-pill">
                  <span className="mini-dot" />
                  <span className="mini-line" />
                </span>
              </>
            ) : kind === "island" ? (
              <span className={`mini-pill ${id === "neon" ? "neon-edge" : id === "holo" ? "holo-edge" : ""}`}>
                {id === "aurora" && (
                  <span className="mini-aurora">
                    <span />
                    <span />
                  </span>
                )}
                <span className="mini-dot" />
                <span className="mini-line" />
              </span>
            ) : (
              <span className={`mini-dock ${id === "neon" ? "neon-edge" : id === "holo" ? "holo-edge" : ""}`}>
                {[0, 1, 2, 3, 4].map((i) => (
                  <span key={i} className="mini-icon" style={{ animationDelay: `${i * 0.12}s` }} />
                ))}
              </span>
            )}
          </span>
          <span className="style-label">{label}</span>
          <span className="style-hint">{hint}</span>
          {value === id && (
            <motion.span layoutId={`style-check-${kind}`} className="style-check">
              ✓
            </motion.span>
          )}
        </button>
      ))}
    </div>
  );
}

function IslandSection({ s, update }: Props) {
  return (
    <>
      <PageHeader title="Island" subtitle="Estilo, música, widgets y avisos." />
      <Group title="Estilo">
        <StylePicker
          value={s.islandStyle}
          onChange={(islandStyle) => update({ islandStyle })}
          options={[
            ["classic", "Clásico", "Negro puro, como una muesca"],
            ["glass", "Vidrio", "Translúcido con brillo"],
            ["neon", "Neón", "Borde de color que gira"],
            ["aurora", "Aurora", "Luces que se mueven"],
            ["holo", "Holo", "Tornasol iridiscente"],
            ["outline", "Contorno", "Transparente con borde"],
            ["gradient", "Degradado", "Tu color de acento, en movimiento"],
            ["sunset", "Atardecer", "Naranja, rosa y violeta"],
            ["pearl", "Perla", "Blanco nacarado"],
            ["terminal", "Terminal", "Verde de consola"],
          ]}
          kind="island"
        />
      </Group>
      <Group title="Forma">
        <StylePicker
          value={s.islandShape}
          onChange={(islandShape) => update({ islandShape })}
          options={[
            ["pill", "Píldora", "Flotando bajo el borde"],
            ["notch", "Muesca", "Pegada arriba, como un portátil"],
            ["squircle", "Suave", "Esquinas menos redondas"],
          ]}
          kind="shape"
        />
      </Group>
      <Group title="Música">
        <Row label="Visualizador de audio" hint="Barras que reaccionan al sonido real del sistema.">
          <Toggle on={s.visualizer} onChange={(visualizer) => update({ visualizer })} />
        </Row>
        <Row label="Brillo ambiental" hint="Tiñe el Island con el color de la carátula.">
          <Toggle on={s.ambient} onChange={(ambient) => update({ ambient })} />
        </Row>
      </Group>
      <Group title="Widgets de «Hoy»">
        <Row label="Widget izquierdo">
          <Select value={s.widgetA} options={WIDGET_OPTIONS} onChange={(widgetA) => update({ widgetA })} />
        </Row>
        <Row label="Widget derecho">
          <Select value={s.widgetB} options={WIDGET_OPTIONS} onChange={(widgetB) => update({ widgetB })} />
        </Row>
        <Row label="Reloj mundial" hint="Ciudad que muestra el widget de reloj mundial.">
          <Select
            value={s.worldClockTz}
            options={TIMEZONES.map((tz) => [tz, tz.split("/").pop()!.replace(/_/g, " ")] as [string, string])}
            onChange={(worldClockTz) => update({ worldClockTz })}
          />
        </Row>
      </Group>
      <Group title="Letra">
        <Row
          label="Mostrar la letra"
          hint="Letras sincronizadas de LRCLIB (lrclib.net). Se envía el título y el artista de la canción."
        >
          <Toggle on={s.lyrics} onChange={(lyrics) => update({ lyrics })} />
        </Row>
        <Row label="Letra en la píldora" hint="La línea que suena reemplaza al título mientras escuchas.">
          <Toggle on={s.lyricsInPill} onChange={(lyricsInPill) => update({ lyricsInPill })} />
        </Row>
        <Row label="Hora y batería con música" hint="La píldora de música también muestra la hora y la batería.">
          <Toggle on={s.musicStatus} onChange={(musicStatus) => update({ musicStatus })} />
        </Row>
        {s.musicStatus && (
          <Row
            label="Diseño de la píldora de música"
            hint="Actividad: hora y artista bajo el título. Reproductor: barra de progreso y la hora a la derecha."
          >
            <Segmented
              value={s.musicLayout}
              options={[
                ["live", "Actividad"],
                ["player", "Reproductor"],
              ]}
              onChange={(musicLayout) => update({ musicLayout })}
            />
          </Row>
        )}
      </Group>
      <Group title="Avisos">
        <Row label="Indicador de volumen" hint="El Island muestra el nivel al cambiar el volumen.">
          <Toggle on={s.volumeHud} onChange={(volumeHud) => update({ volumeHud })} />
        </Row>
        <Row label="Reemplazar el indicador de Windows" hint="Las teclas de volumen las gestiona Mareola.">
          <Toggle on={s.customVolumeKeys} onChange={(customVolumeKeys) => update({ customVolumeKeys })} />
        </Row>
        <Row label="Indicador de brillo" hint="El Island muestra el nivel al cambiar el brillo (teclas Fn).">
          <Toggle on={s.brightnessHud} onChange={(brightnessHud) => update({ brightnessHud })} />
        </Row>
        <Row label="Dispositivos" hint="USB y cambios de salida de audio.">
          <Toggle on={s.deviceAlerts} onChange={(deviceAlerts) => update({ deviceAlerts })} />
        </Row>
        <Row label="Batería baja" hint="Avisa al bajar de este nivel.">
          <Select
            value={String(s.lowBattery)}
            options={[
              ["0", "Nunca"],
              ["10", "10 %"],
              ["15", "15 %"],
              ["20", "20 %"],
              ["25", "25 %"],
              ["30", "30 %"],
            ]}
            onChange={(v) => update({ lowBattery: Number(v) })}
          />
        </Row>
      </Group>
      <Group title="Comportamiento">
        <Row
          label="Apartarse en pantalla completa"
          hint="En juegos, vídeos o presentaciones. Acerca el cursor al borde para verlo."
        >
          <Toggle on={s.hideInFullscreen} onChange={(hideInFullscreen) => update({ hideInFullscreen })} />
        </Row>
        <Row label="Apartarse de las ventanas" hint="En navegadores y apps con pestañas arriba.">
          <Toggle on={s.islandMakeWay} onChange={(islandMakeWay) => update({ islandMakeWay })} />
        </Row>
      </Group>
      <Group title="Clima">
        <WeatherCity s={s} update={update} />
        <Row label="Unidad">
          <Segmented
            value={s.tempUnit}
            options={[
              ["c", "°C"],
              ["f", "°F"],
            ]}
            onChange={(tempUnit) => update({ tempUnit })}
          />
        </Row>
      </Group>
      <Group title="Archivos">
        <Row label="Recordar archivos" hint="Conserva la lista de archivos al reiniciar.">
          <Toggle on={s.shelfPersist} onChange={(shelfPersist) => update({ shelfPersist })} />
        </Row>
      </Group>
    </>
  );
}

function DockSection({ s, update }: Props) {
  return (
    <>
      <PageHeader title="Dock" subtitle="Estilo, comportamiento y contenido." />
      <Group title="Estilo">
        <StylePicker
          value={s.dockStyle}
          onChange={(dockStyle) => update({ dockStyle })}
          options={[
            ["glass", "Vidrio", "Sobrio, con borde fino"],
            ["solid", "Sólido", "Opaco, más contraste"],
            ["minimal", "Minimal", "Solo iconos"],
            ["neon", "Neón", "Borde de color que gira"],
            ["holo", "Holo", "Tornasol iridiscente"],
            ["aurora", "Aurora", "Luces que ondulan dentro"],
            ["ambient", "Ambiente", "Del color de la carátula"],
            ["frost", "Escarcha", "Vidrio claro con reflejos"],
          ]}
          kind="dock"
        />
      </Group>
      <Group title="Forma">
        <StylePicker
          value={s.dockLayout}
          onChange={(dockLayout) => update({ dockLayout })}
          options={[
            ["floating", "Flotante", "Centrado, como siempre"],
            ["full", "Barra completa", "De lado a lado"],
            ["split", "Cápsulas", "Burbujas separadas"],
          ]}
          kind="docklayout"
        />
      </Group>
      <Group title="Comportamiento">
        <Row label="Ocultar la barra de tareas de Windows" hint="El dock la reemplaza. Se restaura al salir.">
          <Toggle on={s.hideTaskbar} onChange={(hideTaskbar) => update({ hideTaskbar })} />
        </Row>
        <Row
          label="Modo"
          hint="Inteligente: se esconde solo cuando una ventana lo tapa. Auto-ocultar: aparece al llevar el cursor al borde."
        >
          <Segmented
            value={s.dockMode}
            options={[
              ["fixed", "Fijo"],
              ["smart", "Inteligente"],
              ["autohide", "Auto-ocultar"],
            ]}
            onChange={(dockMode) => update({ dockMode })}
          />
        </Row>
        <Row label="Atajos Win + 1…9" hint="Abren las apps del dock por orden. Requiere ocultar la barra.">
          <Toggle on={s.winHotkeys} onChange={(winHotkeys) => update({ winHotkeys })} />
        </Row>
      </Group>
      <Group title="Varios monitores">
        <Row label="Dock en todos los monitores">
          <Toggle on={s.dockAllMonitors} onChange={(dockAllMonitors) => update({ dockAllMonitors })} />
        </Row>
        <Row label="Solo las ventanas de cada monitor" hint="Cada dock muestra las apps abiertas en su pantalla.">
          <Toggle on={s.dockOwnWindows} onChange={(dockOwnWindows) => update({ dockOwnWindows })} />
        </Row>
      </Group>
      <Group title="Contenido">
        <Row label="Vista previa de ventanas" hint="Miniaturas en vivo al dejar el cursor sobre un icono.">
          <Toggle on={s.dockPreviews} onChange={(dockPreviews) => update({ dockPreviews })} />
        </Row>
        <Row label="Accesos rápidos" hint="Descargas, Documentos y Papelera al final del dock.">
          <Toggle on={s.dockExtras} onChange={(dockExtras) => update({ dockExtras })} />
        </Row>
        <Row label="Zona de estado" hint="Wi-Fi, volumen, batería y reloj; abren los paneles de Windows.">
          <Toggle on={s.dockStatus} onChange={(dockStatus) => update({ dockStatus })} />
        </Row>
      </Group>
    </>
  );
}

interface Place {
  name: string;
  admin1?: string;
  country?: string;
  latitude: number;
  longitude: number;
}

/** Buscador de ciudad (Open-Meteo, sin clave). Solo se envía el texto buscado. */
function WeatherCity({ s, update }: Props) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Place[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const search = async () => {
    if (!query.trim()) return;
    setError(null);
    try {
      const url = `https://geocoding-api.open-meteo.com/v1/search?count=5&language=es&name=${encodeURIComponent(query.trim())}`;
      const data = await (await fetch(url)).json();
      setResults(data.results ?? []);
    } catch {
      setError("No se pudo buscar. ¿Hay conexión?");
    }
  };

  const choose = (p: Place) => {
    update({
      weatherCity: [p.name, p.country].filter(Boolean).join(", "),
      weatherLat: p.latitude,
      weatherLon: p.longitude,
    });
    setResults(null);
    setQuery("");
  };

  return (
    <div className="row column">
      <div className="row-text">
        <span className="row-label">Ciudad</span>
        <span className="row-hint">
          {s.weatherCity
            ? `Mostrando el clima de ${s.weatherCity}.`
            : "Elige una ciudad para ver el clima en el Island."}
        </span>
      </div>
      <form
        className="search"
        onSubmit={(e) => {
          e.preventDefault();
          search();
        }}
      >
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Buscar ciudad…" />
        <button type="submit">Buscar</button>
        {s.weatherCity && (
          <button
            type="button"
            className="ghost"
            onClick={() => update({ weatherCity: "", weatherLat: null, weatherLon: null })}
          >
            Quitar
          </button>
        )}
      </form>
      {error && <p className="error">{error}</p>}
      {results && (
        <ul className="results">
          {results.length === 0 && <li className="none">Sin resultados</li>}
          {results.map((p) => (
            <li key={`${p.latitude},${p.longitude}`}>
              <button type="button" onClick={() => choose(p)}>
                <strong>{p.name}</strong>
                <span>{[p.admin1, p.country].filter(Boolean).join(", ")}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const WIDGET_OPTIONS: [WidgetKind, string][] = [
  ["weather", "Clima"],
  ["worldclock", "Reloj mundial"],
  ["moon", "Fase de la luna"],
  ["battery", "Batería"],
  ["system", "Sistema (CPU y RAM)"],
  ["pomodoro", "Pomodoro"],
  ["nexttask", "Siguiente tarea"],
];

const TIMEZONES = [
  "America/Mexico_City",
  "America/Bogota",
  "America/Lima",
  "America/Santiago",
  "America/Argentina/Buenos_Aires",
  "America/Caracas",
  "America/New_York",
  "America/Chicago",
  "America/Los_Angeles",
  "America/Sao_Paulo",
  "Europe/Madrid",
  "Europe/London",
  "Europe/Paris",
  "Europe/Berlin",
  "Asia/Tokyo",
  "Asia/Seoul",
  "Asia/Shanghai",
  "Asia/Dubai",
  "Asia/Kolkata",
  "Australia/Sydney",
];

// ---- Controles ----

function Select<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: [T, string][];
  onChange: (v: T) => void;
}) {
  return (
    <select className="select" value={value} onChange={(e) => onChange(e.target.value as T)}>
      {options.map(([v, label]) => (
        <option key={v} value={v}>
          {label}
        </option>
      ))}
    </select>
  );
}

type UpdateState =
  | { kind: "idle" }
  | { kind: "checking" }
  | { kind: "latest" }
  | { kind: "available"; version: string }
  | { kind: "installing" }
  | { kind: "error"; message: string };

/** Versión actual y botón para buscar e instalar actualizaciones. */
function UpdateRow() {
  const [version, setVersion] = useState("");
  const [state, setState] = useState<UpdateState>({ kind: "idle" });
  useEffect(() => {
    getVersion()
      .then(setVersion)
      .catch(() => {});
  }, []);

  const check = async () => {
    setState({ kind: "checking" });
    try {
      const update = await invoke<{ version: string } | null>("check_update");
      setState(update ? { kind: "available", version: update.version } : { kind: "latest" });
    } catch (e) {
      setState({ kind: "error", message: String(e) });
    }
  };
  const install = async () => {
    setState({ kind: "installing" });
    try {
      await invoke("install_update");
    } catch (e) {
      setState({ kind: "error", message: String(e) });
    }
  };

  const hint = {
    idle: "Mareola las busca sola y te avisa en el Island.",
    checking: "Buscando…",
    latest: "Tienes la última versión.",
    available: state.kind === "available" ? `Hay una versión nueva: ${state.version}.` : "",
    installing: "Descargando e instalando… Mareola se reiniciará.",
    error: state.kind === "error" ? `No se pudo comprobar: ${state.message}` : "",
  }[state.kind];

  return (
    <Row label={version ? `Mareola ${version}` : "Mareola"} hint={hint}>
      {state.kind === "available" ? (
        <button type="button" className="plain-button" onClick={install}>
          Instalar
        </button>
      ) : (
        <button
          type="button"
          className="plain-button"
          onClick={check}
          disabled={state.kind === "checking" || state.kind === "installing"}
        >
          Buscar
        </button>
      )}
    </Row>
  );
}

const openCredit = (id: "open-meteo" | "cc-by") => invoke("open_credit", { id }).catch(() => {});

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="group">
      <h2>{title}</h2>
      <div className="card">{children}</div>
    </section>
  );
}

function Row({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="row">
      <div className="row-text">
        <span className="row-label">{label}</span>
        {hint && <span className="row-hint">{hint}</span>}
      </div>
      {children}
    </div>
  );
}

function Toggle({ on, onChange }: { on: boolean; onChange: (v: boolean) => void }) {
  return (
    <button
      type="button"
      className={`toggle ${on ? "on" : ""}`}
      role="switch"
      aria-checked={on}
      onClick={() => onChange(!on)}
    >
      <motion.span className="knob" layout transition={{ type: "spring", stiffness: 600, damping: 34 }} />
    </button>
  );
}

function Segmented<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: [T, string][];
  onChange: (v: T) => void;
}) {
  return (
    <div className="segmented" role="radiogroup">
      {options.map(([v, label]) => (
        <button
          type="button"
          key={v}
          role="radio"
          aria-checked={value === v}
          className={value === v ? "on" : ""}
          onClick={() => onChange(v)}
        >
          {value === v && (
            <motion.span layoutId={`seg-${options.map((o) => o[0]).join("")}`} className="seg-highlight" />
          )}
          <span>{label}</span>
        </button>
      ))}
    </div>
  );
}
