#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod appbar;
mod audio;
mod brightness;
mod devices;
mod events_server;
mod extras;
mod foreground;
mod hotkeys;
mod island;
mod media;
mod osd;
mod paths;
mod pins;
mod previews;
mod radios;
mod session;
mod settings;
mod shelf;
mod shelf_drop;
mod startup;
mod system;
mod taskbar;
mod updater;
mod visualizer;
mod win;
mod window_watcher;

use std::sync::Mutex;
use std::thread;
use std::time::Duration;

use settings::Settings;
use tauri::menu::{Menu, MenuItem};
use tauri::tray::TrayIconBuilder;
use tauri::{AppHandle, EventTarget, Manager, Monitor, RunEvent, WebviewUrl, WebviewWindowBuilder};

/// Alto del dock en píxeles lógicos.
const DOCK_HEIGHT: f64 = 72.0;

/// Evita que dos recolocaciones de los docks se pisen.
static LAYOUT_LOCK: Mutex<()> = Mutex::new(());

/// ¿El evento va a una ventana de dock? (hay una por monitor: "dock", "dock-1"…)
pub fn is_dock(target: &EventTarget) -> bool {
    matches!(target, EventTarget::WebviewWindow { label } if label.starts_with("dock"))
}

pub fn is_label(target: &EventTarget, name: &str) -> bool {
    matches!(target, EventTarget::WebviewWindow { label } if label == name)
}

/// Deja todo como estaba: libera el espacio de los docks y devuelve la barra nativa.
pub(crate) fn cleanup() {
    hotkeys::set_enabled(false);
    hotkeys::set_volume_keys(false);
    osd::set_enabled(false);
    appbar::remove();
    taskbar::restore();
}

fn main() {
    // Modo de rescate: `mareola.exe --restaurar-barra` devuelve la barra de
    // Windows y libera el espacio de los docks si la app se cerró de golpe, y
    // termina sin abrir nada. Lo usa el instalador si la app no responde.
    if std::env::args().any(|a| a == "--restaurar-barra") {
        taskbar::recover_after_crash();
        appbar::release_stale();
        return;
    }

    // Si algo hace panic, no dejar al usuario sin barra de tareas.
    let default_hook = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        cleanup();
        default_hook(info);
    }));

    settings::load();
    shelf::load();

    let app = tauri::Builder::default()
        // Una sola copia: si se vuelve a abrir Mareola (menú Inicio,
        // `mareola.exe --settings`…), la copia que ya funciona abre sus Ajustes
        // en vez de arrancar otro Island y otro dock.
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            show_settings_async(app);
        }))
        .plugin(tauri_plugin_updater::Builder::new().build())
        .invoke_handler(tauri::generate_handler![
            win::list_windows,
            win::activate_window,
            win::close_window,
            win::open_start_menu,
            win::open_shell_flyout,
            win::dock_monitor,
            island::set_island_hit_rect,
            media::media_current,
            media::media_toggle,
            media::media_next,
            media::media_previous,
            media::media_seek,
            system::system_stats,
            audio::set_volume,
            audio::set_mute,
            brightness::get_brightness,
            brightness::set_brightness,
            radios::get_radios,
            radios::set_radio,
            pins::get_pinned,
            pins::set_pinned,
            pins::launch_app,
            settings::get_settings,
            settings::update_settings,
            previews::show_previews,
            previews::hide_previews,
            shelf::get_shelf,
            shelf::add_to_shelf,
            shelf::remove_from_shelf,
            shelf::clear_shelf,
            shelf::open_shelf_item,
            shelf::reveal_shelf_item,
            shelf::drag_shelf_item,
            extras::get_dock_extras,
            extras::open_extra,
            extras::open_credit,
            events_server::activity_action,
            updater::check_update,
            updater::install_update,
            open_settings,
            open_welcome,
            close_welcome,
        ])
        .setup(|app| {
            // Si la ejecución anterior murió sin restaurar la barra, se arregla
            // aquí. Va dentro de `setup` (y no al principio de `main`) porque
            // `setup` solo corre en la copia que se queda abierta: una segunda
            // copia que se cierra al ver que ya hay otra no debe tocar la barra
            // ni el espacio de los docks de la primera.
            taskbar::recover_after_crash();
            appbar::release_stale();
            setup_tray(app)?;
            if let Some(island) = app.get_webview_window("island") {
                island::init(&island)?;
            }
            let s = settings::get();
            apply_island(app.handle(), &s);
            hotkeys::set_volume_keys(s.volume_keys_on());
            osd::set_enabled(s.hide_windows_osd());
            layout_docks(app.handle().clone());
            watch_monitors(app.handle().clone());
            window_watcher::start(app.handle().clone());
            events_server::start(app.handle().clone());
            media::start(app.handle().clone());
            system::start(app.handle().clone());
            audio::start_watcher(app.handle().clone());
            brightness::start(app.handle().clone());
            foreground::start(app.handle().clone());
            devices::start(app.handle().clone());
            session::start(app.handle().clone());
            shelf_drop::start(app.handle().clone());
            updater::start(app.handle().clone());
            // Si el inicio automático está activado, reescribir la ruta del
            // ejecutable (por si la app se movió o se actualizó). Solo en release.
            if settings::get().autostart && !cfg!(debug_assertions) {
                if let Err(e) = startup::apply(true) {
                    eprintln!("[inicio] {e}");
                }
            }
            // Si Mareola se cierra por un fallo o se cuelga, Windows la vuelve a
            // abrir (tras al menos 60 s abierta). También tras reiniciar por
            // Windows Update. Salir desde la bandeja no cuenta como fallo.
            #[cfg(not(debug_assertions))]
            unsafe {
                use windows::Win32::System::Recovery::{
                    RegisterApplicationRestart, REGISTER_APPLICATION_RESTART_FLAGS,
                };
                let _ = RegisterApplicationRestart(windows::core::w!(""), REGISTER_APPLICATION_RESTART_FLAGS(0));
            }
            // Primera vez: bienvenida para elegir qué hace la app (nada se toca antes).
            if !settings::get().onboarded {
                show_welcome_async(app.handle());
            }
            visualizer::start(app.handle().clone());
            hotkeys::start(app.handle().clone());
            // `mareola.exe --settings` abre los ajustes al arrancar.
            if std::env::args().any(|a| a == "--settings") {
                show_settings_async(app.handle());
            }
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error al construir la app");

    app.run(|_handle, event| {
        if let RunEvent::Exit = event {
            cleanup();
        }
    });
}

/// Vuelve a dejar todo como dicen los ajustes (tras un `cleanup()` que no
/// terminó en salir, p. ej. si falló una actualización).
pub(crate) fn restore_layout(app: &AppHandle) {
    let s = settings::get();
    hotkeys::set_volume_keys(s.volume_keys_on());
    osd::set_enabled(s.hide_windows_osd());
    layout_docks(app.clone());
}

/// Muestra u oculta el Island según «Qué usar».
fn apply_island(app: &AppHandle, s: &Settings) {
    if let Some(island) = app.get_webview_window("island") {
        let _ = if s.island_on() { island.show() } else { island.hide() };
    }
}

/// Reacciona a un cambio de ajustes que afecta al backend.
pub fn apply_settings(app: &AppHandle, old: &Settings, new: &Settings) {
    hotkeys::set_volume_keys(new.volume_keys_on());
    osd::set_enabled(new.hide_windows_osd());
    if old.components != new.components {
        apply_island(app, new);
    }
    if old.autostart != new.autostart {
        if let Err(e) = startup::apply(new.autostart) {
            eprintln!("[inicio] {e}");
        }
    }
    if old.hide_taskbar != new.hide_taskbar
        || old.components != new.components
        || old.dock_mode != new.dock_mode
        || old.dock_all_monitors != new.dock_all_monitors
    {
        layout_docks(app.clone());
    } else {
        hotkeys::set_enabled(new.win_hotkeys && new.taskbar_hidden());
    }
}

/// Etiqueta del dock de cada monitor: el principal es "dock".
fn dock_label(index: usize, primary: bool) -> String {
    if primary {
        "dock".into()
    } else {
        format!("dock-{index}")
    }
}

fn same_monitor(a: &Monitor, b: &Monitor) -> bool {
    a.position() == b.position() && a.size() == b.size()
}

/// Crea, coloca o cierra los docks según los monitores y los ajustes.
/// El cambio de la barra nativa es asíncrono en Explorer, así que se espera un momento.
fn layout_docks(app: AppHandle) {
    thread::spawn(move || {
        let Ok(_guard) = LAYOUT_LOCK.lock() else { return };
        let s = settings::get();
        appbar::remove();
        if s.taskbar_hidden() {
            taskbar::hide();
        } else {
            taskbar::restore();
        }
        hotkeys::set_enabled(s.win_hotkeys && s.taskbar_hidden());

        // «Solo Island»: sin docks (la barra de Windows ya se restauró arriba).
        if !s.dock_on() {
            for (label, window) in app.webview_windows() {
                if label.starts_with("dock") {
                    appbar::forget(&label);
                    let _ = if label == "dock" { window.hide() } else { window.destroy() };
                }
            }
            return;
        }
        thread::sleep(Duration::from_millis(350));

        let primary = app.primary_monitor().ok().flatten();
        let monitors = app.available_monitors().unwrap_or_default();
        let mut wanted: Vec<(String, Monitor)> = Vec::new();
        for (i, m) in monitors.into_iter().enumerate() {
            let is_primary = primary.as_ref().is_some_and(|p| same_monitor(p, &m));
            if is_primary || s.dock_all_monitors {
                wanted.push((dock_label(i, is_primary), m));
            }
        }

        // Cerrar docks de monitores que ya no están (o si se desactivó "todos los monitores").
        for (label, window) in app.webview_windows() {
            if label.starts_with("dock-") && !wanted.iter().any(|(l, _)| *l == label) {
                appbar::forget(&label);
                let _ = window.destroy();
            }
        }

        for (label, monitor) in wanted {
            let window = match app.get_webview_window(&label) {
                Some(w) => w,
                None => match create_dock_window(&app, &label) {
                    Ok(w) => w,
                    Err(e) => {
                        eprintln!("[dock] no se pudo crear {label}: {e}");
                        continue;
                    }
                },
            };
            let result = if s.dock_mode == "autohide" || s.dock_mode == "smart" {
                appbar::init_floating(&app, &window, &monitor, DOCK_HEIGHT)
            } else {
                appbar::init_fixed(&app, &window, &monitor, DOCK_HEIGHT)
            };
            if let Err(e) = result {
                eprintln!("[dock] no se pudo colocar {label}: {e}");
            }
        }
    });
}

/// Ventana de dock para un monitor secundario (misma configuración que "dock").
fn create_dock_window(app: &AppHandle, label: &str) -> tauri::Result<tauri::WebviewWindow> {
    WebviewWindowBuilder::new(app, label, WebviewUrl::App("dock.html".into()))
        .title("Dock")
        .transparent(true)
        .decorations(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .resizable(false)
        .shadow(false)
        .focused(false)
        .visible(false)
        .inner_size(800.0, DOCK_HEIGHT)
        .build()
}

/// Si cambian los monitores (conectar/desconectar, resolución), recolocar los docks.
fn watch_monitors(app: AppHandle) {
    thread::spawn(move || {
        let snapshot = |app: &AppHandle| -> Vec<(i32, i32, u32, u32)> {
            app.available_monitors()
                .unwrap_or_default()
                .iter()
                .map(|m| (m.position().x, m.position().y, m.size().width, m.size().height))
                .collect()
        };
        let mut last = snapshot(&app);
        loop {
            thread::sleep(Duration::from_secs(3));
            let now = snapshot(&app);
            if now != last {
                last = now;
                layout_docks(app.clone());
            }
        }
    });
}

/// Abre (o enfoca) la ventana de ajustes.
///
/// Tiene que ser `async`: en Windows, crear una ventana desde un comando
/// síncrono (que corre en el hilo de la interfaz) bloquea su carga y la
/// ventana se queda en blanco.
#[tauri::command]
async fn open_settings(app: AppHandle) {
    show_settings(&app);
}

/// Crea la ventana de ajustes. Llamar fuera del hilo de la interfaz.
fn show_settings(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("settings") {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
        return;
    }
    if let Err(e) = WebviewWindowBuilder::new(app, "settings", WebviewUrl::App("settings.html".into()))
        .title("Ajustes · Mareola")
        .inner_size(760.0, 600.0)
        .min_inner_size(620.0, 480.0)
        .center()
        .focused(true)
        .build()
    {
        eprintln!("[ajustes] no se pudo abrir la ventana: {e}");
    }
}

/// Ventana de bienvenida (primera ejecución o desde Ajustes).
///
/// Va siempre encima: en la primera ejecución la barra de Windows no se toca
/// hasta terminarla, y si queda tapada por otra ventana (Windows no siempre deja
/// que una app recién abierta tome el foco) parece que Mareola no funciona.
fn show_welcome(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("welcome") {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_always_on_top(true);
        let _ = w.set_focus();
        return;
    }
    if let Err(e) = WebviewWindowBuilder::new(app, "welcome", WebviewUrl::App("welcome.html".into()))
        .title("Bienvenida · Mareola")
        .inner_size(720.0, 520.0)
        .resizable(false)
        .maximizable(false)
        .center()
        .always_on_top(true)
        .focused(true)
        .build()
    {
        eprintln!("[bienvenida] no se pudo abrir la ventana: {e}");
    }
}

fn show_welcome_async(app: &AppHandle) {
    let app = app.clone();
    thread::spawn(move || show_welcome(&app));
}

/// Async por la misma razón que `open_settings` (evita el bloqueo en Windows).
#[tauri::command]
async fn open_welcome(app: AppHandle) {
    show_welcome(&app);
}

#[tauri::command]
async fn close_welcome(app: AppHandle) {
    if let Some(w) = app.get_webview_window("welcome") {
        let _ = w.destroy();
    }
}

/// Desde la bandeja (hilo de la interfaz): crear la ventana en otro hilo.
fn show_settings_async(app: &AppHandle) {
    let app = app.clone();
    thread::spawn(move || show_settings(&app));
}

fn setup_tray(app: &tauri::App) -> tauri::Result<()> {
    let open = MenuItem::with_id(app, "settings", "Ajustes…", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Salir", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&open, &quit])?;

    let mut builder =
        TrayIconBuilder::new().menu(&menu).tooltip("Mareola").on_menu_event(|app, event| match event.id().as_ref() {
            "settings" => show_settings_async(app),
            "quit" => {
                cleanup();
                app.exit(0);
            }
            _ => {}
        });
    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }
    builder.build(app)?;
    Ok(())
}
