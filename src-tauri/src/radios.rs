//! Encender/apagar WiFi y Bluetooth (Windows.Devices.Radios).

use serde::Serialize;
use windows::Devices::Radios::{Radio, RadioKind, RadioState};

use crate::audio::ensure_com;

#[derive(Serialize)]
pub struct Radios {
    /// None = el equipo no tiene esa radio.
    wifi: Option<bool>,
    bluetooth: Option<bool>,
}

fn all() -> windows::core::Result<Vec<Radio>> {
    ensure_com();
    let list = Radio::GetRadiosAsync()?.join()?;
    (0..list.Size()?).map(|i| list.GetAt(i)).collect()
}

fn state_of(radios: &[Radio], kind: RadioKind) -> Option<bool> {
    radios.iter().find(|r| r.Kind().ok() == Some(kind)).and_then(|r| r.State().ok()).map(|s| s == RadioState::On)
}

#[tauri::command]
pub async fn get_radios() -> Radios {
    let radios = all().unwrap_or_default();
    Radios { wifi: state_of(&radios, RadioKind::WiFi), bluetooth: state_of(&radios, RadioKind::Bluetooth) }
}

#[tauri::command]
pub async fn set_radio(kind: String, on: bool) -> Result<(), String> {
    let kind = match kind.as_str() {
        "wifi" => RadioKind::WiFi,
        "bluetooth" => RadioKind::Bluetooth,
        _ => return Err("tipo de radio desconocido".into()),
    };
    let radios = all().map_err(|e| e.to_string())?;
    let _ = Radio::RequestAccessAsync().and_then(|op| op.join());
    let state = if on { RadioState::On } else { RadioState::Off };
    for radio in radios.iter().filter(|r| r.Kind().ok() == Some(kind)) {
        radio.SetStateAsync(state).and_then(|op| op.join()).map_err(|e| e.to_string())?;
    }
    Ok(())
}
