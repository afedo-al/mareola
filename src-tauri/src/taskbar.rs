//! Oculta y restaura la barra de tareas nativa de Windows.
//!
//! Ocultar = poner la barra en "ocultar automáticamente" (así libera el espacio
//! que reserva) + esconder su ventana en todos los monitores.
//!
//! Red de seguridad: antes de ocultarla se guarda el estado original en un
//! archivo marcador. Si la app muere sin restaurar, al volver a abrirse lee el
//! marcador y lo deja todo como estaba (y existe scripts/restaurar-barra.ps1).

use std::fs;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::thread;
use std::time::Duration;

use windows::core::{w, PCWSTR};
use windows::Win32::Foundation::{HWND, LPARAM};
use windows::Win32::UI::Shell::{
    SHAppBarMessage, ABM_GETSTATE, ABM_SETSTATE, ABS_ALWAYSONTOP, ABS_AUTOHIDE, APPBARDATA,
};
use windows::Win32::UI::WindowsAndMessaging::{
    FindWindowExW, FindWindowW, IsWindowVisible, ShowWindow, SW_HIDE, SW_SHOWNA,
};

static HIDDEN: AtomicBool = AtomicBool::new(false);
static KEEPER_STARTED: AtomicBool = AtomicBool::new(false);

fn marker_path() -> Option<PathBuf> {
    crate::paths::data_file("taskbar-hidden")
}

fn read_marker() -> Option<u32> {
    fs::read_to_string(marker_path()?).ok()?.trim().parse().ok()
}

/// Barra principal + las de los monitores secundarios.
fn taskbar_windows() -> Vec<HWND> {
    let mut found = Vec::new();
    unsafe {
        if let Ok(h) = FindWindowW(w!("Shell_TrayWnd"), PCWSTR::null()) {
            if !h.is_invalid() {
                found.push(h);
            }
        }
        let mut after: Option<HWND> = None;
        while let Ok(h) = FindWindowExW(None, after, w!("Shell_SecondaryTrayWnd"), PCWSTR::null()) {
            if h.is_invalid() {
                break;
            }
            found.push(h);
            after = Some(h);
        }
    }
    found
}

fn appbar_state() -> u32 {
    let mut abd = APPBARDATA { cbSize: std::mem::size_of::<APPBARDATA>() as u32, ..Default::default() };
    unsafe { SHAppBarMessage(ABM_GETSTATE, &mut abd) as u32 }
}

fn set_appbar_state(state: u32) {
    let Some(&tray) = taskbar_windows().first() else {
        return;
    };
    let mut abd = APPBARDATA {
        cbSize: std::mem::size_of::<APPBARDATA>() as u32,
        hWnd: tray,
        lParam: LPARAM(state as isize),
        ..Default::default()
    };
    unsafe {
        SHAppBarMessage(ABM_SETSTATE, &mut abd);
    }
}

fn show_all(visible: bool) {
    for h in taskbar_windows() {
        unsafe {
            let _ = ShowWindow(h, if visible { SW_SHOWNA } else { SW_HIDE });
        }
    }
}

/// Llamar al arrancar: si quedó un marcador, la app anterior no restauró la barra.
pub fn recover_after_crash() {
    if let Some(original) = read_marker() {
        set_appbar_state(original);
        show_all(true);
        if let Some(p) = marker_path() {
            let _ = fs::remove_file(p);
        }
    }
}

pub fn hide() {
    if HIDDEN.swap(true, Ordering::SeqCst) {
        return;
    }
    let original = appbar_state();
    if let Some(p) = marker_path() {
        if let Some(dir) = p.parent() {
            let _ = fs::create_dir_all(dir);
        }
        let _ = fs::write(&p, original.to_string());
    }
    set_appbar_state(original | ABS_AUTOHIDE);
    show_all(false);
    start_keeper();
}

/// Explorer se reinició (al iniciar sesión, tras un cuelgue...): la barra
/// vuelve en su modo normal. Si Mareola la tenía oculta, se oculta otra vez.
pub fn reapply() {
    if HIDDEN.load(Ordering::SeqCst) {
        set_appbar_state(appbar_state() | ABS_AUTOHIDE);
        show_all(false);
    }
}

pub fn restore() {
    if !HIDDEN.swap(false, Ordering::SeqCst) {
        return;
    }
    let original = read_marker().unwrap_or(ABS_ALWAYSONTOP);
    set_appbar_state(original);
    show_all(true);
    if let Some(p) = marker_path() {
        let _ = fs::remove_file(p);
    }
}

/// Explorer vuelve a mostrar la barra en algunos casos (tecla Win, reinicio de
/// explorer, monitor nuevo...). Este hilo la vuelve a esconder.
fn start_keeper() {
    if KEEPER_STARTED.swap(true, Ordering::SeqCst) {
        return;
    }
    thread::spawn(|| loop {
        thread::sleep(Duration::from_millis(500));
        if !HIDDEN.load(Ordering::SeqCst) {
            continue;
        }
        for h in taskbar_windows() {
            unsafe {
                if IsWindowVisible(h).as_bool() {
                    let _ = ShowWindow(h, SW_HIDE);
                }
            }
        }
    });
}
