//! Vigila la ventana en primer plano para dos cosas:
//! - Pantalla completa (juegos, vídeos, presentaciones): el Island y los
//!   docks fijos de ese monitor se apartan (evento `fullscreen`).
//! - Rectángulo de la ventana activa, para el dock "inteligente", que se
//!   esconde solo cuando una ventana lo tapa.
//! - Ventana que llega al borde de arriba justo donde está el Island (p. ej.
//!   Chrome maximizado, con sus pestañas): el Island se recoge (evento
//!   `island-tuck`) para no tapar nada.

use std::ffi::c_void;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::thread;
use std::time::Duration;

use tauri::{AppHandle, Emitter, Manager};
use windows::Win32::Foundation::POINT;
use windows::Win32::Foundation::{HWND, RECT};
use windows::Win32::Graphics::Dwm::{DwmGetWindowAttribute, DWMWA_EXTENDED_FRAME_BOUNDS};
use windows::Win32::Graphics::Gdi::{
    GetMonitorInfoW, MonitorFromPoint, MonitorFromWindow, MONITORINFO, MONITOR_DEFAULTTONEAREST,
    MONITOR_DEFAULTTOPRIMARY,
};
use windows::Win32::UI::WindowsAndMessaging::{
    GetClassNameW, GetForegroundWindow, GetWindowLongPtrW, GetWindowRect, GetWindowThreadProcessId, IsIconic,
    GWL_STYLE, WS_CAPTION,
};

use crate::settings;

/// Rectángulo (px físicos) de la ventana activa que no es nuestra ni el escritorio.
static FOREGROUND: Mutex<Option<RECT>> = Mutex::new(None);
static FULLSCREEN: AtomicBool = AtomicBool::new(false);

pub fn foreground_rect() -> Option<RECT> {
    FOREGROUND.lock().ok().and_then(|r| *r)
}

pub fn is_fullscreen() -> bool {
    FULLSCREEN.load(Ordering::SeqCst)
}

fn class_of(h: HWND) -> String {
    let mut buf = [0u16; 64];
    let n = unsafe { GetClassNameW(h, &mut buf) }.max(0) as usize;
    String::from_utf16_lossy(&buf[..n])
}

/// Rectángulo visible real (sin la sombra invisible que añade Windows 11).
fn visible_rect(h: HWND) -> RECT {
    let mut r = RECT::default();
    let ok = unsafe {
        DwmGetWindowAttribute(
            h,
            DWMWA_EXTENDED_FRAME_BOUNDS,
            &mut r as *mut RECT as *mut c_void,
            std::mem::size_of::<RECT>() as u32,
        )
    }
    .is_ok();
    if !ok {
        unsafe {
            let _ = GetWindowRect(h, &mut r);
        }
    }
    r
}

pub fn start(app: AppHandle) {
    thread::spawn(move || {
        let own_pid = std::process::id();
        let mut last_fullscreen = false;
        let mut last_tuck = false;
        let mut tuck_fg: isize = 0;
        let mut tuck_app = false;
        loop {
            thread::sleep(Duration::from_millis(300));
            let fg = unsafe { GetForegroundWindow() };
            if fg.is_invalid() {
                continue;
            }
            let mut pid = 0u32;
            unsafe { GetWindowThreadProcessId(fg, Some(&mut pid)) };
            // Si el foco está en nuestras ventanas, mantener el estado anterior.
            if pid == own_pid {
                continue;
            }

            // Escritorio, barra de tareas o ventana minimizada: nada tapa nada.
            let class = class_of(fg);
            let shell = matches!(class.as_str(), "Progman" | "WorkerW" | "Shell_TrayWnd" | "Shell_SecondaryTrayWnd");
            let minimized = unsafe { IsIconic(fg) }.as_bool();
            let rect = (!shell && !minimized).then(|| visible_rect(fg));
            if let Ok(mut f) = FOREGROUND.lock() {
                *f = rect;
            }

            // ¿Ocupa el monitor entero? (juegos, vídeo, F11, presentaciones)
            // Una app maximizada normal también puede cubrir todo el monitor si
            // el dock no reserva espacio, pero conserva su barra de título: eso
            // no es pantalla completa.
            let has_caption = unsafe { GetWindowLongPtrW(fg, GWL_STYLE) } as u32 & WS_CAPTION.0 == WS_CAPTION.0;
            let fullscreen = !has_caption
                && rect.is_some_and(|r| {
                    let mut info =
                        MONITORINFO { cbSize: std::mem::size_of::<MONITORINFO>() as u32, ..Default::default() };
                    let mon = unsafe { MonitorFromWindow(fg, MONITOR_DEFAULTTONEAREST) };
                    unsafe { GetMonitorInfoW(mon, &mut info) }.as_bool()
                        && r.left <= info.rcMonitor.left
                        && r.top <= info.rcMonitor.top
                        && r.right >= info.rcMonitor.right
                        && r.bottom >= info.rcMonitor.bottom
                })
                && settings::get().hide_in_fullscreen;

            let s = settings::get();
            // Mirar el ejecutable solo cuando cambia la ventana activa.
            if fg.0 as isize != tuck_fg {
                tuck_fg = fg.0 as isize;
                tuck_app = crate::win::uses_top_bar(fg);
            }
            let tuck = s.island_make_way && s.island_on() && tuck_app && rect.is_some_and(|r| reaches_island(fg, &r));
            if tuck != last_tuck {
                last_tuck = tuck;
                let _ = app.emit_to("island", "island-tuck", tuck);
            }

            FULLSCREEN.store(fullscreen, Ordering::SeqCst);
            if fullscreen != last_fullscreen {
                last_fullscreen = fullscreen;
                let _ = app.emit_to("island", "fullscreen", fullscreen);
                // Los docks fijos del monitor de esa ventana también se apartan.
                let fg_mon = unsafe { MonitorFromWindow(fg, MONITOR_DEFAULTTONEAREST) };
                for (label, window) in app.webview_windows() {
                    if !label.starts_with("dock") || crate::appbar::is_floating(&label) {
                        continue;
                    }
                    let Ok(h) = window.hwnd() else { continue };
                    let dock_mon = unsafe { MonitorFromWindow(HWND(h.0), MONITOR_DEFAULTTONEAREST) };
                    let hide = fullscreen && dock_mon == fg_mon;
                    let _ = window.set_ignore_cursor_events(hide);
                    let _ = app.emit_to(label.as_str(), "dock-visibility", !hide);
                }
            }
        }
    });
}

/// ¿La ventana llega al borde de arriba del monitor principal justo donde está
/// el Island (arriba al centro)? Así pasa con una ventana maximizada o pegada
/// arriba: sus pestañas o su barra de título quedarían debajo del Island.
fn reaches_island(fg: HWND, r: &RECT) -> bool {
    unsafe {
        let primary = MonitorFromPoint(POINT { x: 0, y: 0 }, MONITOR_DEFAULTTOPRIMARY);
        if MonitorFromWindow(fg, MONITOR_DEFAULTTONEAREST) != primary {
            return false;
        }
        let mut info = MONITORINFO { cbSize: std::mem::size_of::<MONITORINFO>() as u32, ..Default::default() };
        if !GetMonitorInfoW(primary, &mut info).as_bool() {
            return false;
        }
        let m = info.rcMonitor;
        let center = (m.left + m.right) / 2;
        // Unos píxeles de margen: las ventanas maximizadas a veces asoman un poco.
        r.top <= m.top + 8 && r.left < center && r.right > center && r.bottom > m.top + 40
    }
}
