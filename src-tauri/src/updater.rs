//! Actualizaciones automáticas desde GitHub Releases.
//!
//! - Al arrancar (y cada 15 min) se busca una versión nueva. Si la hay, el Island
//!   la anuncia unos segundos en primer plano y luego la deja discreta, con los
//!   botones "Actualizar" y "Luego". Tras "Luego" no se repite esa versión
//!   hasta el próximo arranque.
//! - Desde Ajustes → General también se puede buscar e instalar a mano.
//! - Las actualizaciones van firmadas: la app solo instala las que estén
//!   firmadas con nuestra clave (la pública está en tauri.conf.json).
//!
//! Solo funciona en la versión instalada (en desarrollo no se busca nada).

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::Duration;

use serde::Serialize;
use tauri::{AppHandle, Emitter};
use tauri_plugin_updater::UpdaterExt;

/// Id de la actividad del Island que avisa de la actualización.
pub const ACTIVITY_ID: &str = "mareola-update";

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct UpdateInfo {
    version: String,
    notes: Option<String>,
}

pub fn start(app: AppHandle) {
    if cfg!(debug_assertions) {
        return;
    }
    std::thread::spawn(move || {
        // Dar tiempo a que todo arranque y a que haya conexión.
        std::thread::sleep(Duration::from_secs(20));
        loop {
            if let Ok(Some(info)) = tauri::async_runtime::block_on(check(&app)) {
                let same = |m: &Mutex<Option<String>>| {
                    m.lock().map(|v| v.as_deref() == Some(info.version.as_str())).unwrap_or(false)
                };
                // Cada versión se anuncia una sola vez (y nunca tras «Luego»).
                if !same(&DISMISSED) && !same(&ANNOUNCED) {
                    announce(&app, &info);
                }
            }
            // Consultar latest.json es una descarga mínima: cada 15 min basta para
            // enterarse pronto de una versión nueva con la app ya abierta.
            std::thread::sleep(Duration::from_secs(15 * 60));
        }
    });
}

async fn check(app: &AppHandle) -> Result<Option<UpdateInfo>, String> {
    let update = app.updater().map_err(|e| e.to_string())?.check().await.map_err(|e| e.to_string())?;
    Ok(update.map(|u| UpdateInfo { version: u.version.clone(), notes: u.body.clone() }))
}

/// Versión descartada con "Luego" (no se vuelve a anunciar hasta reiniciar).
static DISMISSED: Mutex<Option<String>> = Mutex::new(None);
static ANNOUNCED: Mutex<Option<String>> = Mutex::new(None);

fn update_activity(info: &UpdateInfo, priority: u32) -> serde_json::Value {
    serde_json::json!({
        "id": ACTIVITY_ID,
        "source": "Mareola",
        "title": format!("Mareola {} disponible", info.version),
        "subtitle": "Nueva versión lista para instalar",
        "icon": "⬆",
        "accent": "#34d399",
        "priority": priority,
        "actions": [
            { "id": "install", "label": "Actualizar" },
            { "id": "later", "label": "Luego" }
        ]
    })
}

fn announce(app: &AppHandle, info: &UpdateInfo) {
    if let Ok(mut a) = ANNOUNCED.lock() {
        *a = Some(info.version.clone());
    }
    // Primero, unos segundos en primer plano (como un aviso de USB)...
    let _ = app.emit_to("island", "activity-upsert", update_activity(info, 35));
    // ...y después se queda discreta, sin tapar la música ni otras actividades.
    let app = app.clone();
    let info = info.clone();
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_secs(8));
        if !INSTALLING.load(Ordering::SeqCst) && ANNOUNCED.lock().map(|a| a.is_some()).unwrap_or(false) {
            let _ = app.emit_to("island", "activity-upsert", update_activity(&info, 1));
        }
    });
}

/// Se pulsó un botón de la actividad de actualización.
pub fn on_action(app: &AppHandle, action: &str) {
    let _ = app.emit_to("island", "activity-remove", ACTIVITY_ID);
    let announced = ANNOUNCED.lock().ok().and_then(|mut a| a.take());
    if action == "later" {
        if let Ok(mut d) = DISMISSED.lock() {
            *d = announced;
        }
    }
    if action == "install" {
        // La pantalla de carga sale al instante, antes de volver a consultar.
        progress(app, "Preparando la actualización…", None);
        let app = app.clone();
        tauri::async_runtime::spawn(async move {
            let _ = install(&app).await;
        });
    }
}

fn progress(app: &AppHandle, title: &str, value: Option<f64>) {
    let mut activity = serde_json::json!({
        "id": ACTIVITY_ID,
        "source": "Mareola",
        "title": title,
        "icon": "⬇",
        "priority": 5,
        "ttl": 120
    });
    // Sin progreso conocido, el campo no se envía (el Island no muestra barra).
    if let Some(v) = value {
        activity["progress"] = v.into();
    }
    let _ = app.emit_to("island", "activity-upsert", activity);
}

fn failed(app: &AppHandle, reason: &str) {
    let _ = app.emit_to(
        "island",
        "activity-upsert",
        serde_json::json!({
            "id": ACTIVITY_ID,
            "source": "Mareola",
            "title": "No se pudo actualizar",
            "subtitle": reason,
            "icon": "!",
            "accent": "#f87171",
            "priority": 35,
            "ttl": 120,
            "actions": [
                { "id": "install", "label": "Reintentar" },
                { "id": "later", "label": "Cerrar" }
            ]
        }),
    );
}

/// Hay una instalación en curso (desde el Island o desde Ajustes).
static INSTALLING: AtomicBool = AtomicBool::new(false);

async fn install(app: &AppHandle) -> Result<(), String> {
    if INSTALLING.swap(true, Ordering::SeqCst) {
        return Err("ya se está instalando".into());
    }
    let result = install_inner(app).await;
    INSTALLING.store(false, Ordering::SeqCst);
    // Un fallo nunca deja la pantalla de carga puesta: se cambia por un aviso
    // con «Reintentar» (que vuelve a empezar) y «Cerrar».
    if let Err(e) = &result {
        failed(app, e);
    }
    result
}

async fn install_inner(app: &AppHandle) -> Result<(), String> {
    let update = app
        .updater()
        .map_err(|e| e.to_string())?
        .check()
        .await
        .map_err(|e| e.to_string())?
        .ok_or("ya tienes la última versión")?;

    let title = format!("Descargando Mareola {}", update.version);
    progress(app, &title, Some(0.0));
    let mut done: usize = 0;
    let mut shown_percent = 0u64;
    let bytes = update
        .download(
            |chunk, total| {
                done += chunk;
                if let Some(total) = total.filter(|t| *t > 0) {
                    // Avisar solo cuando sube el porcentaje (no en cada trozo).
                    let percent = (done as u64 * 100 / total).min(100);
                    if percent > shown_percent {
                        shown_percent = percent;
                        progress(app, &title, Some(percent as f64 / 100.0));
                    }
                }
            },
            || {},
        )
        .await
        .map_err(|e| format!("No se pudo descargar ({e})"))?;

    // El instalador cierra la app sin pasar por la salida normal: antes,
    // devolver la barra de Windows y liberar el espacio de los docks.
    progress(app, "Instalando… Mareola se reiniciará", None);
    crate::cleanup();
    if let Err(e) = update.install(bytes) {
        // Si falló, todo vuelve a como estaba.
        crate::restore_layout(app);
        return Err(format!("No se pudo instalar ({e})"));
    }
    app.restart();
}

// ---- Comandos de Ajustes ----

#[tauri::command]
pub async fn check_update(app: AppHandle) -> Result<Option<UpdateInfo>, String> {
    if cfg!(debug_assertions) {
        return Err("las actualizaciones solo funcionan en la versión instalada".into());
    }
    check(&app).await
}

#[tauri::command]
pub async fn install_update(app: AppHandle) -> Result<(), String> {
    if cfg!(debug_assertions) {
        return Err("las actualizaciones solo funcionan en la versión instalada".into());
    }
    install(&app).await
}
