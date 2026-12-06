//! Proveedor de música nativo: lee lo que suena en Windows (Spotify, navegador,
//! reproductor de Windows, etc.) con las Media Session de Windows (SMTC) y lo
//! manda al Island con el evento `media-update`.
//!
//! Todo lo de WinRT vive en un único hilo. Los comandos del frontend (play/pausa,
//! siguiente, anterior) se le envían por un canal.

use std::sync::mpsc::{channel, RecvTimeoutError, Sender};
use std::sync::{Mutex, OnceLock};
use std::thread;
use std::time::Duration;

use base64::Engine;
use serde::Serialize;
use tauri::{AppHandle, Emitter};
use windows::Media::Control::{
    GlobalSystemMediaTransportControlsSession as Session,
    GlobalSystemMediaTransportControlsSessionManager as SessionManager,
    GlobalSystemMediaTransportControlsSessionPlaybackStatus as PlaybackStatus,
};
use windows::Storage::Streams::{DataReader, IRandomAccessStreamReference};
use windows::Win32::System::Com::{CoInitializeEx, COINIT_MULTITHREADED};

#[derive(Serialize, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct MediaState {
    title: String,
    artist: String,
    album: String,
    /// App que reproduce (p. ej. "Spotify.exe", "Chrome").
    source: String,
    playing: bool,
    /// Posición en el momento `updated_at_ms`; el frontend interpola el resto.
    position_ms: i64,
    duration_ms: i64,
    /// Hora Unix en ms de la última actualización de la posición.
    updated_at_ms: i64,
    /// Carátula como data URL.
    artwork: Option<String>,
    can_next: bool,
    can_previous: bool,
}

enum Command {
    TogglePlay,
    Next,
    Previous,
    /// Saltar a una posición (ms desde el inicio de la canción).
    Seek(i64),
}

static COMMANDS: OnceLock<Mutex<Sender<Command>>> = OnceLock::new();
static CURRENT: Mutex<Option<MediaState>> = Mutex::new(None);

/// Diferencia entre la época de Windows (1601) y la Unix, en unidades de 100 ns.
const WINDOWS_TO_UNIX_EPOCH: i64 = 116_444_736_000_000_000;
const MAX_ARTWORK_BYTES: u32 = 4 * 1024 * 1024;

pub fn start(app: AppHandle) {
    let (tx, rx) = channel();
    let _ = COMMANDS.set(Mutex::new(tx));

    thread::spawn(move || {
        unsafe {
            let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
        }
        let manager = loop {
            match SessionManager::RequestAsync().and_then(|op| op.join()) {
                Ok(m) => break m,
                Err(e) => {
                    eprintln!("[media] SMTC no disponible: {e}");
                    thread::sleep(Duration::from_secs(5));
                }
            }
        };

        let mut artwork = Artwork::default();
        let mut first = true;
        loop {
            match rx.recv_timeout(Duration::from_millis(1000)) {
                Ok(cmd) => {
                    if let Ok(session) = manager.GetCurrentSession() {
                        let _ = run(&session, cmd);
                    }
                    // Darle tiempo a la app para que actualice su estado.
                    thread::sleep(Duration::from_millis(150));
                }
                Err(RecvTimeoutError::Timeout) => {}
                Err(RecvTimeoutError::Disconnected) => return,
            }

            let state = manager
                .GetCurrentSession()
                .ok()
                .and_then(|s| read_state(&s, &mut artwork).ok())
                .filter(|s| !s.title.is_empty());

            let mut current = match CURRENT.lock() {
                Ok(c) => c,
                Err(_) => continue,
            };
            if first || *current != state {
                first = false;
                // También a los docks (estilo "Ambiente" toma el color de la carátula).
                let _ = app.emit_filter("media-update", &state, |t| crate::is_dock(t) || crate::is_label(t, "island"));
                *current = state;
            }
        }
    });
}

fn run(session: &Session, cmd: Command) -> windows::core::Result<()> {
    let op = match cmd {
        Command::TogglePlay => session.TryTogglePlayPauseAsync()?,
        Command::Next => session.TrySkipNextAsync()?,
        Command::Previous => session.TrySkipPreviousAsync()?,
        Command::Seek(ms) => {
            let start = session.GetTimelineProperties()?.StartTime()?.Duration;
            session.TryChangePlaybackPositionAsync(start + ms.max(0) * 10_000)?
        }
    };
    op.join()?;
    Ok(())
}

/// La carátula solo se vuelve a leer cuando cambia la canción (o si aún no llegó).
#[derive(Default)]
struct Artwork {
    track: String,
    data: Option<String>,
}

fn read_state(session: &Session, artwork: &mut Artwork) -> windows::core::Result<MediaState> {
    let props = session.TryGetMediaPropertiesAsync()?.join()?;
    let title = props.Title()?.to_string_lossy();
    let artist = props.Artist()?.to_string_lossy();
    let album = props.AlbumTitle()?.to_string_lossy();
    let source = session.SourceAppUserModelId()?.to_string_lossy();

    let info = session.GetPlaybackInfo()?;
    let playing = info.PlaybackStatus()? == PlaybackStatus::Playing;
    let controls = info.Controls()?;

    let timeline = session.GetTimelineProperties()?;
    let start = timeline.StartTime()?.Duration;
    let end = timeline.EndTime()?.Duration;
    let position = timeline.Position()?.Duration;
    let updated = timeline.LastUpdatedTime()?.UniversalTime;

    let track = format!("{source}|{title}|{artist}|{album}");
    if artwork.track != track || artwork.data.is_none() {
        artwork.track = track;
        artwork.data = props.Thumbnail().ok().and_then(|t| read_thumbnail(&t));
    }

    Ok(MediaState {
        title,
        artist,
        album,
        source,
        playing,
        position_ms: (position - start).max(0) / 10_000,
        duration_ms: (end - start).max(0) / 10_000,
        updated_at_ms: (updated - WINDOWS_TO_UNIX_EPOCH) / 10_000,
        artwork: artwork.data.clone(),
        can_next: controls.IsNextEnabled().unwrap_or(false),
        can_previous: controls.IsPreviousEnabled().unwrap_or(false),
    })
}

fn read_thumbnail(reference: &IRandomAccessStreamReference) -> Option<String> {
    let stream = reference.OpenReadAsync().ok()?.join().ok()?;
    let size = u32::try_from(stream.Size().ok()?).ok()?;
    if size == 0 || size > MAX_ARTWORK_BYTES {
        return None;
    }
    let reader = DataReader::CreateDataReader(&stream).ok()?;
    reader.LoadAsync(size).ok()?.join().ok()?;
    let mut bytes = vec![0u8; size as usize];
    reader.ReadBytes(&mut bytes).ok()?;
    let mime = stream
        .ContentType()
        .map(|m| m.to_string_lossy())
        .ok()
        .filter(|m| m.starts_with("image/"))
        .unwrap_or_else(|| "image/png".into());
    Some(format!("data:{mime};base64,{}", base64::engine::general_purpose::STANDARD.encode(bytes)))
}

fn send(cmd: Command) {
    if let Some(tx) = COMMANDS.get().and_then(|m| m.lock().ok()) {
        let _ = tx.send(cmd);
    }
}

pub fn is_playing() -> bool {
    CURRENT.lock().ok().is_some_and(|c| c.as_ref().is_some_and(|m| m.playing))
}

// ---- Comandos del frontend ----

/// Estado actual, para cuando el Island se carga después del primer evento.
#[tauri::command]
pub fn media_current() -> Option<MediaState> {
    CURRENT.lock().ok().and_then(|c| c.clone())
}

#[tauri::command]
pub fn media_toggle() {
    send(Command::TogglePlay);
}

#[tauri::command]
pub fn media_next() {
    send(Command::Next);
}

#[tauri::command]
pub fn media_previous() {
    send(Command::Previous);
}

/// Saltar a un momento de la canción (al pulsar una línea de la letra).
#[tauri::command]
pub fn media_seek(position_ms: i64) {
    send(Command::Seek(position_ms));
}
