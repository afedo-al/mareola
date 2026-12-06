//! Ajustes de la app, guardados en %APPDATA%\Mareola\settings.json.
//! Cualquier ventana los lee con `get_settings` y los cambia con
//! `update_settings` (parcial); todas reciben el evento `settings-changed`.

use std::fs;
use std::path::PathBuf;
use std::sync::RwLock;

use serde::{Deserialize, Serialize};
use serde_json::Value;
use tauri::{AppHandle, Emitter};

#[derive(Serialize, Deserialize, Clone, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct Settings {
    // General
    /// "dark" | "light" | "auto" (sigue a Windows)
    pub theme: String,
    pub accent: String,
    pub clock24: bool,
    // Island
    pub visualizer: bool,
    pub ambient: bool,
    pub volume_hud: bool,
    pub weather_city: String,
    pub weather_lat: Option<f64>,
    pub weather_lon: Option<f64>,
    /// "c" | "f"
    pub temp_unit: String,
    pub shelf_persist: bool,
    // Dock
    pub hide_taskbar: bool,
    /// "fixed" (reserva espacio) | "autohide" (aparece al tocar el borde)
    pub dock_mode: String,
    pub dock_previews: bool,
    pub dock_extras: bool,
    pub win_hotkeys: bool,
    // Añadidos después (con valor por defecto si faltan en el archivo)
    pub brightness_hud: bool,
    /// Las teclas de volumen las maneja la app: sin el indicador de Windows.
    pub custom_volume_keys: bool,
    pub dock_all_monitors: bool,
    /// En cada monitor, el dock muestra solo las ventanas de ese monitor.
    pub dock_own_windows: bool,
    /// Zona de estado (Wi-Fi, volumen, batería, reloj) al final del dock.
    pub dock_status: bool,
    /// "classic" | "glass" | "neon" | "aurora" | "holo" | "outline" | "gradient" | "sunset" | "pearl" | "terminal"
    pub island_style: String,
    /// "pill" (flotante) | "notch" (pegada arriba) | "squircle" (esquinas suaves)
    pub island_shape: String,
    /// "glass" | "solid" | "minimal" | "neon" | "holo"
    pub dock_style: String,
    /// "floating" (centrado) | "full" (barra completa) | "split" (cápsulas)
    pub dock_layout: String,
    /// "full" | "reduced"
    pub motion: String,
    /// Buscar la letra de lo que suena (LRCLIB).
    pub lyrics: bool,
    /// Mostrar la línea actual de la letra en la píldora en lugar del título.
    pub lyrics_in_pill: bool,
    /// Mostrar la hora y la batería en la píldora mientras suena música.
    pub music_status: bool,
    /// Diseño de la píldora de música con hora y batería: "live" | "player".
    pub music_layout: String,
    /// Widgets de la pestaña "Hoy" (izquierda y derecha).
    pub widget_a: String,
    pub widget_b: String,
    /// Zona horaria del widget de reloj mundial (formato IANA, p. ej. "Europe/Madrid").
    pub world_clock_tz: String,
    /// El Island y los docks se apartan cuando una app ocupa toda la pantalla.
    pub hide_in_fullscreen: bool,
    /// Avisos al conectar USB o cambiar la salida de audio.
    pub device_alerts: bool,
    /// Aviso de batería baja a partir de este porcentaje (0 = desactivado).
    pub low_battery: u8,
    /// Ya se mostró la bienvenida (primera ejecución).
    pub onboarded: bool,
    /// Abrir la app al iniciar sesión en Windows.
    pub autostart: bool,
    /// Qué se usa: "both" (Island y dock) | "island" (solo Island) | "dock" (solo dock).
    pub components: String,
    /// El Island se recoge en una rayita cuando una ventana llega al borde de
    /// arriba (p. ej. las pestañas de Chrome maximizado).
    pub island_make_way: bool,
}

pub const WIDGETS: [&str; 7] = ["weather", "worldclock", "moon", "battery", "system", "pomodoro", "nexttask"];

impl Default for Settings {
    fn default() -> Self {
        Self {
            theme: "dark".into(),
            accent: "#6e8bff".into(),
            clock24: true,
            visualizer: true,
            ambient: true,
            volume_hud: true,
            weather_city: String::new(),
            weather_lat: None,
            weather_lon: None,
            temp_unit: "c".into(),
            shelf_persist: false,
            // Seguro por defecto: no se toca la barra hasta elegirlo en la bienvenida.
            hide_taskbar: false,
            dock_mode: "fixed".into(),
            dock_previews: true,
            dock_extras: true,
            win_hotkeys: true,
            brightness_hud: true,
            custom_volume_keys: false,
            dock_all_monitors: true,
            dock_own_windows: true,
            dock_status: true,
            island_style: "classic".into(),
            island_shape: "pill".into(),
            dock_style: "glass".into(),
            dock_layout: "floating".into(),
            motion: "full".into(),
            lyrics: true,
            lyrics_in_pill: true,
            music_status: true,
            music_layout: "live".into(),
            widget_a: "worldclock".into(),
            widget_b: "moon".into(),
            world_clock_tz: "America/New_York".into(),
            hide_in_fullscreen: true,
            device_alerts: true,
            low_battery: 20,
            onboarded: false,
            autostart: false,
            components: "both".into(),
            island_make_way: true,
        }
    }
}

fn valid_hex(c: &str) -> bool {
    let hex = c.strip_prefix('#').unwrap_or("");
    hex.len() == 6 && hex.chars().all(|ch| ch.is_ascii_hexdigit())
}

impl Settings {
    /// Corrige valores fuera de rango en vez de fallar.
    fn sanitize(mut self) -> Self {
        let d = Settings::default();
        if !["dark", "light", "auto"].contains(&self.theme.as_str()) {
            self.theme = d.theme;
        }
        if !valid_hex(&self.accent) {
            self.accent = d.accent;
        }
        if !["fixed", "autohide", "smart"].contains(&self.dock_mode.as_str()) {
            self.dock_mode = d.dock_mode;
        }
        if !["c", "f"].contains(&self.temp_unit.as_str()) {
            self.temp_unit = d.temp_unit;
        }
        if !["classic", "glass", "neon", "aurora", "holo", "outline", "gradient", "sunset", "pearl", "terminal"]
            .contains(&self.island_style.as_str())
        {
            self.island_style = d.island_style;
        }
        if !["glass", "solid", "minimal", "neon", "holo", "aurora", "ambient", "frost"]
            .contains(&self.dock_style.as_str())
        {
            self.dock_style = d.dock_style.clone();
        }
        if !["floating", "full", "split"].contains(&self.dock_layout.as_str()) {
            self.dock_layout = d.dock_layout.clone();
        }
        self.low_battery = self.low_battery.min(50);
        if !WIDGETS.contains(&self.widget_a.as_str()) {
            self.widget_a = d.widget_a.clone();
        }
        if !WIDGETS.contains(&self.widget_b.as_str()) {
            self.widget_b = d.widget_b.clone();
        }
        // Zona IANA: letras, "/", "_", "-" y "+"; el frontend comprueba que exista.
        let tz_ok = !self.world_clock_tz.is_empty()
            && self.world_clock_tz.len() <= 64
            && self.world_clock_tz.chars().all(|c| c.is_ascii_alphanumeric() || "/_-+".contains(c));
        if !tz_ok {
            self.world_clock_tz = d.world_clock_tz.clone();
        }
        if !["pill", "notch", "squircle"].contains(&self.island_shape.as_str()) {
            self.island_shape = d.island_shape;
        }
        if !["live", "player"].contains(&self.music_layout.as_str()) {
            self.music_layout = d.music_layout.clone();
        }
        if !["both", "island", "dock"].contains(&self.components.as_str()) {
            self.components = d.components.clone();
        }
        if !["full", "reduced"].contains(&self.motion.as_str()) {
            self.motion = d.motion;
        }
        self.weather_city = self.weather_city.chars().take(80).collect();
        self.weather_lat = self.weather_lat.filter(|v| v.is_finite() && v.abs() <= 90.0);
        self.weather_lon = self.weather_lon.filter(|v| v.is_finite() && v.abs() <= 180.0);
        self
    }
}

static SETTINGS: RwLock<Option<Settings>> = RwLock::new(None);

fn file() -> Option<PathBuf> {
    crate::paths::data_file("settings.json")
}

impl Settings {
    /// ¿Se usa el Island?
    pub fn island_on(&self) -> bool {
        self.components != "dock"
    }

    /// ¿Se usa el dock?
    pub fn dock_on(&self) -> bool {
        self.components != "island"
    }

    /// Las teclas de volumen solo las maneja la app si hay Island donde mostrarlas.
    pub fn volume_keys_on(&self) -> bool {
        self.custom_volume_keys && self.island_on()
    }

    /// El aviso de Windows solo se oculta si el Island muestra el suyo.
    pub fn hide_windows_osd(&self) -> bool {
        self.brightness_hud && self.island_on()
    }

    /// La barra de Windows solo se oculta si el dock la reemplaza.
    pub fn taskbar_hidden(&self) -> bool {
        self.hide_taskbar && self.dock_on()
    }
}

pub fn load() {
    let loaded = file()
        .and_then(|f| fs::read_to_string(f).ok())
        .and_then(|s| serde_json::from_str::<Settings>(&s).ok())
        .map(Settings::sanitize)
        .unwrap_or_default();
    if let Ok(mut s) = SETTINGS.write() {
        *s = Some(loaded);
    }
}

pub fn get() -> Settings {
    SETTINGS.read().ok().and_then(|s| s.clone()).unwrap_or_default()
}

fn save(settings: &Settings) -> Result<(), String> {
    let path = file().ok_or("sin carpeta APPDATA")?;
    if let Some(dir) = path.parent() {
        fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    let json = serde_json::to_string_pretty(settings).map_err(|e| e.to_string())?;
    fs::write(path, json).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn get_settings() -> Settings {
    get()
}

/// Aplica un cambio parcial, p. ej. `{ "theme": "light" }`.
#[tauri::command]
pub fn update_settings(app: AppHandle, patch: Value) -> Result<Settings, String> {
    let old = get();
    let mut merged = serde_json::to_value(&old).map_err(|e| e.to_string())?;
    let Value::Object(current) = &mut merged else {
        return Err("ajustes corruptos".into());
    };
    let Value::Object(patch) = patch else {
        return Err("el cambio debe ser un objeto".into());
    };
    for (key, value) in patch {
        if current.contains_key(&key) {
            current.insert(key, value);
        }
    }
    let new = serde_json::from_value::<Settings>(merged).map_err(|e| e.to_string())?.sanitize();
    save(&new)?;
    if let Ok(mut s) = SETTINGS.write() {
        *s = Some(new.clone());
    }
    let _ = app.emit("settings-changed", &new);
    crate::apply_settings(&app, &old, &new);
    Ok(new)
}
