//! Abrir la app al iniciar sesión en Windows.
//!
//! Se usa la clave de usuario `HKCU\...\CurrentVersion\Run` (no necesita
//! permisos de administrador y aparece en Administrador de tareas → Inicio).
//! Además se marca como habilitada en `StartupApproved`: es donde el
//! Administrador de tareas guarda si una app de inicio está desactivada, y si
//! lo estuviera, Windows ignoraría la clave Run. Mientras «Abrir al iniciar
//! Windows» esté encendido en Ajustes, Mareola se vuelve a habilitar ahí.

use std::ffi::c_void;

use windows::core::{w, PCWSTR};
use windows::Win32::Foundation::{ERROR_FILE_NOT_FOUND, ERROR_SUCCESS};
use windows::Win32::System::Registry::{RegDeleteKeyValueW, RegSetKeyValueW, HKEY_CURRENT_USER, REG_BINARY, REG_SZ};

const RUN_KEY: PCWSTR = w!("Software\\Microsoft\\Windows\\CurrentVersion\\Run");
const VALUE_NAME: PCWSTR = w!("Mareola");
const APPROVED_KEY: PCWSTR = w!(r"Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run");
/// Primer byte 02 = habilitada (03 = desactivada en el Administrador de tareas).
const APPROVED_ON: [u8; 12] = [2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
/// Nombre usado por versiones anteriores; se borra para no dejar entradas viejas.
const OLD_VALUE_NAME: PCWSTR = w!("DynamicIsland");

/// Activa o desactiva el inicio automático con la ruta del ejecutable actual.
pub fn apply(enabled: bool) -> Result<(), String> {
    // En desarrollo el ejecutable depende del servidor de Vite: si arrancara
    // solo al iniciar sesión, mostraría ventanas en blanco. Solo en la versión
    // instalada (release) se registra.
    if enabled && cfg!(debug_assertions) {
        return Err("el inicio automático solo funciona en la versión instalada".into());
    }
    unsafe {
        let _ = RegDeleteKeyValueW(HKEY_CURRENT_USER, RUN_KEY, OLD_VALUE_NAME);
        if enabled {
            let exe = std::env::current_exe().map_err(|e| e.to_string())?;
            let command = format!("\"{}\"", exe.display());
            let wide: Vec<u16> = command.encode_utf16().chain(Some(0)).collect();
            let status = RegSetKeyValueW(
                HKEY_CURRENT_USER,
                RUN_KEY,
                VALUE_NAME,
                REG_SZ.0,
                Some(wide.as_ptr() as *const c_void),
                (wide.len() * 2) as u32,
            );
            if status != ERROR_SUCCESS {
                return Err(format!("no se pudo activar el inicio automático ({})", status.0));
            }
            let _ = RegSetKeyValueW(
                HKEY_CURRENT_USER,
                APPROVED_KEY,
                VALUE_NAME,
                REG_BINARY.0,
                Some(APPROVED_ON.as_ptr() as *const c_void),
                APPROVED_ON.len() as u32,
            );
        } else {
            let _ = RegDeleteKeyValueW(HKEY_CURRENT_USER, APPROVED_KEY, VALUE_NAME);
            let status = RegDeleteKeyValueW(HKEY_CURRENT_USER, RUN_KEY, VALUE_NAME);
            // Si no existía, ya está desactivado.
            if status != ERROR_SUCCESS && status != ERROR_FILE_NOT_FOUND {
                return Err(format!("no se pudo desactivar el inicio automático ({})", status.0));
            }
        }
    }
    Ok(())
}
