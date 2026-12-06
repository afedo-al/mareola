//! Lectura y control de las ventanas abiertas (lo que muestra el dock).

use std::collections::HashMap;
use std::ffi::c_void;
use std::sync::atomic::{AtomicBool, AtomicIsize, Ordering};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};

use base64::Engine;
use serde::Serialize;
use windows::core::{BOOL, GUID, PCWSTR, PWSTR};
use windows::Win32::Foundation::{CloseHandle, HWND, LPARAM, WPARAM};
use windows::Win32::Foundation::{ERROR_SUCCESS, PROPERTYKEY, SIZE};
use windows::Win32::Graphics::Dwm::{DwmGetWindowAttribute, DWMWA_CLOAKED};
use windows::Win32::Graphics::Gdi::{
    DeleteObject, GetDC, GetDIBits, GetObjectW, ReleaseDC, BITMAP, BITMAPINFO, BITMAPINFOHEADER, BI_RGB,
    DIB_RGB_COLORS, HBITMAP,
};
use windows::Win32::Graphics::Gdi::{MonitorFromWindow, MONITOR_DEFAULTTONEAREST};
use windows::Win32::Storage::FileSystem::FILE_FLAGS_AND_ATTRIBUTES;
use windows::Win32::Storage::Packaging::Appx::GetApplicationUserModelId;
use windows::Win32::System::Com::StructuredStorage::{PropVariantClear, PropVariantToStringAlloc};
use windows::Win32::System::Com::{CoTaskMemFree, IBindCtx};
use windows::Win32::System::Threading::{
    OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION,
};
use windows::Win32::UI::Input::KeyboardAndMouse::{
    SendInput, INPUT, INPUT_0, INPUT_KEYBOARD, KEYBDINPUT, KEYBD_EVENT_FLAGS, KEYEVENTF_KEYUP, VIRTUAL_KEY, VK_LWIN,
};
use windows::Win32::UI::Shell::PropertiesSystem::{IPropertyStore, SHGetPropertyStoreForWindow};
use windows::Win32::UI::Shell::{
    IShellItem, IShellItemImageFactory, SHCreateItemFromParsingName, SIGDN_NORMALDISPLAY, SIIGBF_BIGGERSIZEOK,
    SIIGBF_ICONONLY,
};
use windows::Win32::UI::Shell::{SHGetFileInfoW, SHFILEINFOW, SHGFI_ICON, SHGFI_LARGEICON};
use windows::Win32::UI::WindowsAndMessaging::DestroyIcon;
use windows::Win32::UI::WindowsAndMessaging::{
    EnumWindows, GetClassLongPtrW, GetClassNameW, GetForegroundWindow, GetIconInfo, GetWindow, GetWindowLongPtrW,
    GetWindowTextLengthW, GetWindowTextW, GetWindowThreadProcessId, IsIconic, IsWindow, IsWindowVisible, PostMessageW,
    SendMessageTimeoutW, SetForegroundWindow, ShowWindow, GCLP_HICON, GCLP_HICONSM, GWL_EXSTYLE, GW_OWNER, HICON,
    ICONINFO, ICON_BIG, ICON_SMALL, ICON_SMALL2, SMTO_ABORTIFHUNG, SW_MINIMIZE, SW_RESTORE, WM_CLOSE, WM_GETICON,
    WS_EX_APPWINDOW, WS_EX_TOOLWINDOW,
};

#[derive(Serialize, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct WindowInfo {
    pub hwnd: i64,
    pub title: String,
    pub exe: String,
    pub app_name: String,
    pub icon: Option<String>,
    pub active: bool,
    pub minimized: bool,
    /// Monitor en el que está (para el dock de cada monitor).
    pub monitor: i64,
}

fn monitor_of(h: HWND) -> i64 {
    unsafe { MonitorFromWindow(h, MONITOR_DEFAULTTONEAREST).0 as isize as i64 }
}

/// Última ventana en primer plano que no es nuestra (la actualiza window_watcher).
pub static LAST_FOREGROUND: AtomicIsize = AtomicIsize::new(0);

/// Iconos ya convertidos a PNG, por ruta del ejecutable.
fn icon_cache() -> &'static Mutex<HashMap<String, Option<String>>> {
    static CACHE: OnceLock<Mutex<HashMap<String, Option<String>>>> = OnceLock::new();
    CACHE.get_or_init(|| Mutex::new(HashMap::new()))
}

fn hwnd_from(raw: i64) -> HWND {
    HWND(raw as isize as *mut c_void)
}

pub fn enumerate() -> Vec<WindowInfo> {
    let mut hwnds: Vec<HWND> = Vec::new();
    unsafe {
        let _ = EnumWindows(Some(collect), LPARAM(&mut hwnds as *mut Vec<HWND> as isize));
    }
    let own_pid = std::process::id();
    let fg = LAST_FOREGROUND.load(Ordering::Relaxed);
    hwnds.into_iter().filter_map(|h| unsafe { describe(h, own_pid, fg) }).collect()
}

unsafe extern "system" fn collect(hwnd: HWND, lparam: LPARAM) -> BOOL {
    let list = &mut *(lparam.0 as *mut Vec<HWND>);
    list.push(hwnd);
    BOOL(1)
}

/// Mismas reglas que usa la barra de tareas para decidir qué ventanas mostrar.
unsafe fn is_taskbar_window(h: HWND) -> bool {
    if !IsWindowVisible(h).as_bool() {
        return false;
    }
    let ex = GetWindowLongPtrW(h, GWL_EXSTYLE) as u32;
    if ex & WS_EX_TOOLWINDOW.0 != 0 {
        return false;
    }
    let owned = GetWindow(h, GW_OWNER).map(|o| !o.is_invalid()).unwrap_or(false);
    if owned && ex & WS_EX_APPWINDOW.0 == 0 {
        return false;
    }
    // Ventanas "ocultas" de UWP o de otros escritorios virtuales.
    let mut cloaked: u32 = 0;
    let _ = DwmGetWindowAttribute(
        h,
        DWMWA_CLOAKED,
        &mut cloaked as *mut u32 as *mut c_void,
        std::mem::size_of::<u32>() as u32,
    );
    if cloaked != 0 {
        return false;
    }
    GetWindowTextLengthW(h) > 0
}

unsafe fn describe(h: HWND, own_pid: u32, fg: isize) -> Option<WindowInfo> {
    if !is_taskbar_window(h) {
        return None;
    }
    let mut pid = 0u32;
    GetWindowThreadProcessId(h, Some(&mut pid));
    if pid == own_pid {
        return None;
    }
    let exe = exe_path(pid);
    // Las apps de la Tienda (Calculadora, Configuración…) corren dentro de
    // ApplicationFrameHost: su nombre real sale de la propia ventana.
    let app_name =
        (is_frame_host(&exe)).then(|| window_aumid(h).and_then(|id| packaged_name(&id))).flatten().unwrap_or_else(
            || std::path::Path::new(&exe).file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default(),
        );
    Some(WindowInfo {
        hwnd: h.0 as isize as i64,
        title: window_title(h),
        icon: cached_icon(h, &exe),
        exe,
        app_name,
        active: h.0 as isize == fg,
        minimized: IsIconic(h).as_bool(),
        monitor: monitor_of(h),
    })
}

pub fn title_of(h: HWND) -> String {
    unsafe { window_title(h) }
}

pub fn icon_of(h: HWND) -> Option<String> {
    unsafe {
        let mut pid = 0u32;
        GetWindowThreadProcessId(h, Some(&mut pid));
        let exe = exe_path(pid);
        cached_icon(h, &exe)
    }
}

unsafe fn window_title(h: HWND) -> String {
    let len = GetWindowTextLengthW(h).max(0) as usize;
    let mut buf = vec![0u16; len + 1];
    let n = GetWindowTextW(h, &mut buf).max(0) as usize;
    String::from_utf16_lossy(&buf[..n])
}

unsafe fn exe_path(pid: u32) -> String {
    let Ok(process) = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) else {
        return String::new();
    };
    let mut buf = [0u16; 1024];
    let mut size = buf.len() as u32;
    let ok = QueryFullProcessImageNameW(process, PROCESS_NAME_WIN32, PWSTR(buf.as_mut_ptr()), &mut size).is_ok();
    let _ = CloseHandle(process);
    if ok {
        String::from_utf16_lossy(&buf[..size as usize])
    } else {
        String::new()
    }
}

unsafe fn cached_icon(h: HWND, exe: &str) -> Option<String> {
    // Las apps UWP comparten ejecutable (ApplicationFrameHost), así que van por ventana.
    let key = if exe.is_empty() || is_frame_host(exe) { format!("hwnd:{}", h.0 as isize) } else { exe.to_string() };
    if let Some(hit) = icon_cache().lock().ok()?.get(&key) {
        return hit.clone();
    }
    // Apps de la Microsoft Store (WhatsApp, etc.): su .exe solo trae un icono
    // genérico, así que primero se pide el icono real al Shell por su AUMID.
    let mut pid = 0u32;
    GetWindowThreadProcessId(h, Some(&mut pid));
    // La ventana puede declarar su propia app (las de ApplicationFrameHost
    // siempre lo hacen); si no, se mira el proceso.
    let icon = window_aumid(h)
        .or_else(|| app_user_model_id(pid))
        .and_then(|aumid| packaged_icon(&aumid))
        .or_else(|| window_icon(h).and_then(|i| hicon_to_data_url(i)))
        .or_else(|| file_icon(exe));
    // No guardar fallos: algunas ventanas aún no tienen icono al crearse.
    if icon.is_some() {
        icon_cache().lock().ok()?.insert(key, icon.clone());
    }
    icon
}

/// Icono de un ejecutable en disco (para apps ancladas que no están abiertas).
pub fn file_icon(path: &str) -> Option<String> {
    if path.is_empty() {
        return None;
    }
    if let Some(hit) = icon_cache().lock().ok()?.get(path) {
        if hit.is_some() {
            return hit.clone();
        }
    }
    let wide: Vec<u16> = path.encode_utf16().chain(Some(0)).collect();
    let mut info = SHFILEINFOW::default();
    let ok = unsafe {
        SHGetFileInfoW(
            PCWSTR(wide.as_ptr()),
            FILE_FLAGS_AND_ATTRIBUTES(0),
            Some(&mut info),
            std::mem::size_of::<SHFILEINFOW>() as u32,
            SHGFI_ICON | SHGFI_LARGEICON,
        )
    };
    if ok == 0 || info.hIcon.is_invalid() {
        return None;
    }
    let url = unsafe { hicon_to_data_url(info.hIcon) };
    unsafe {
        let _ = DestroyIcon(info.hIcon);
    }
    if url.is_some() {
        icon_cache().lock().ok()?.insert(path.to_string(), url.clone());
    }
    url
}

unsafe fn window_icon(h: HWND) -> Option<HICON> {
    for kind in [ICON_BIG, ICON_SMALL2, ICON_SMALL] {
        let mut res: usize = 0;
        SendMessageTimeoutW(h, WM_GETICON, WPARAM(kind as usize), LPARAM(0), SMTO_ABORTIFHUNG, 50, Some(&mut res));
        if res != 0 {
            return Some(HICON(res as *mut c_void));
        }
    }
    for idx in [GCLP_HICON, GCLP_HICONSM] {
        let c = GetClassLongPtrW(h, idx);
        if c != 0 {
            return Some(HICON(c as *mut c_void));
        }
    }
    None
}

pub(crate) unsafe fn hicon_to_data_url(icon: HICON) -> Option<String> {
    let mut info = ICONINFO::default();
    GetIconInfo(icon, &mut info).ok()?;
    let result = if info.hbmColor.is_invalid() { None } else { bitmap_to_png(info.hbmColor) };
    // GetIconInfo crea copias de los bitmaps: hay que liberarlas.
    if !info.hbmColor.is_invalid() {
        let _ = DeleteObject(info.hbmColor.into());
    }
    if !info.hbmMask.is_invalid() {
        let _ = DeleteObject(info.hbmMask.into());
    }
    result
}

/// Identificador de app empaquetada (p. ej. "5319275A.WhatsAppDesktop_cv1g1gvanyjgm!App").
/// None para programas normales.
unsafe fn app_user_model_id(pid: u32) -> Option<String> {
    let process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid).ok()?;
    let mut buf = [0u16; 256];
    let mut len = buf.len() as u32;
    let status = GetApplicationUserModelId(process, &mut len, Some(PWSTR(buf.as_mut_ptr())));
    let _ = CloseHandle(process);
    if status != ERROR_SUCCESS || len < 2 {
        return None;
    }
    // `len` incluye el terminador nulo.
    Some(String::from_utf16_lossy(&buf[..len as usize - 1]))
}

fn is_frame_host(exe: &str) -> bool {
    exe.to_lowercase().ends_with("applicationframehost.exe")
}

/// AUMID que declara la propia ventana (propiedad System.AppUserModel.ID).
unsafe fn window_aumid(h: HWND) -> Option<String> {
    const PKEY_APP_USER_MODEL_ID: PROPERTYKEY =
        PROPERTYKEY { fmtid: GUID::from_u128(0x9f4c2855_9f79_4b39_a8d0_e1d42de1d5f3), pid: 5 };
    let store: IPropertyStore = SHGetPropertyStoreForWindow(h).ok()?;
    let mut value = store.GetValue(&PKEY_APP_USER_MODEL_ID).ok()?;
    let text = PropVariantToStringAlloc(&value);
    let _ = PropVariantClear(&mut value);
    let text = text.ok()?;
    let id = text.to_string().ok();
    CoTaskMemFree(Some(text.0 as *const c_void));
    id.filter(|id| !id.is_empty())
}

/// Nombre de una app empaquetada tal como lo muestra el menú Inicio.
unsafe fn packaged_name(aumid: &str) -> Option<String> {
    let path: Vec<u16> = format!("shell:AppsFolder\\{aumid}").encode_utf16().chain(Some(0)).collect();
    let item: IShellItem = SHCreateItemFromParsingName(PCWSTR(path.as_ptr()), None::<&IBindCtx>).ok()?;
    let name = item.GetDisplayName(SIGDN_NORMALDISPLAY).ok()?;
    let text = name.to_string().ok();
    CoTaskMemFree(Some(name.0 as *const c_void));
    text.filter(|t| !t.is_empty())
}

/// Icono de una app empaquetada tal como lo muestra el menú Inicio.
unsafe fn packaged_icon(aumid: &str) -> Option<String> {
    if let Some(hit) = icon_cache().lock().ok()?.get(aumid) {
        return hit.clone();
    }
    let path: Vec<u16> = format!("shell:AppsFolder\\{aumid}").encode_utf16().chain(Some(0)).collect();
    let factory: IShellItemImageFactory = SHCreateItemFromParsingName(PCWSTR(path.as_ptr()), None::<&IBindCtx>).ok()?;
    let bmp = factory.GetImage(SIZE { cx: 64, cy: 64 }, SIIGBF_ICONONLY | SIIGBF_BIGGERSIZEOK).ok()?;
    let url = bitmap_to_png_with(bmp, true);
    let _ = DeleteObject(bmp.into());
    if url.is_some() {
        icon_cache().lock().ok()?.insert(aumid.to_string(), url.clone());
    }
    url
}

unsafe fn bitmap_to_png(bmp: HBITMAP) -> Option<String> {
    bitmap_to_png_with(bmp, false)
}

/// `premultiplied`: el Shell entrega los colores ya multiplicados por el alfa;
/// PNG los espera sin multiplicar (si no, los bordes salen oscuros).
unsafe fn bitmap_to_png_with(bmp: HBITMAP, premultiplied: bool) -> Option<String> {
    let mut meta = BITMAP::default();
    let got =
        GetObjectW(bmp.into(), std::mem::size_of::<BITMAP>() as i32, Some(&mut meta as *mut BITMAP as *mut c_void));
    let (w, h) = (meta.bmWidth, meta.bmHeight);
    if got == 0 || w <= 0 || h <= 0 || w > 256 || h > 256 {
        return None;
    }
    let mut bi = BITMAPINFO::default();
    bi.bmiHeader.biSize = std::mem::size_of::<BITMAPINFOHEADER>() as u32;
    bi.bmiHeader.biWidth = w;
    bi.bmiHeader.biHeight = -h; // de arriba hacia abajo
    bi.bmiHeader.biPlanes = 1;
    bi.bmiHeader.biBitCount = 32;
    bi.bmiHeader.biCompression = BI_RGB.0;

    let mut px = vec![0u8; (w * h * 4) as usize];
    let hdc = GetDC(None);
    let lines = GetDIBits(hdc, bmp, 0, h as u32, Some(px.as_mut_ptr() as *mut c_void), &mut bi, DIB_RGB_COLORS);
    ReleaseDC(None, hdc);
    if lines == 0 {
        return None;
    }
    // BGRA -> RGBA. Los iconos viejos no traen alfa: se vuelven opacos.
    let has_alpha = px.as_chunks::<4>().0.iter().any(|p| p[3] != 0);
    for p in px.as_chunks_mut::<4>().0 {
        p.swap(0, 2);
        if !has_alpha {
            p[3] = 255;
        } else if premultiplied && p[3] > 0 && p[3] < 255 {
            let a = p[3] as u32;
            for c in &mut p[..3] {
                *c = ((*c as u32 * 255 + a / 2) / a).min(255) as u8;
            }
        }
    }
    encode_png(&px, w as u32, h as u32)
}

fn encode_png(rgba: &[u8], w: u32, h: u32) -> Option<String> {
    let mut out = Vec::new();
    {
        let mut enc = png::Encoder::new(&mut out, w, h);
        enc.set_color(png::ColorType::Rgba);
        enc.set_depth(png::BitDepth::Eight);
        let mut writer = enc.write_header().ok()?;
        writer.write_image_data(rgba).ok()?;
    }
    Some(format!("data:image/png;base64,{}", base64::engine::general_purpose::STANDARD.encode(out)))
}

// ---- Comandos que llama el frontend ----

#[tauri::command]
pub async fn list_windows() -> Vec<WindowInfo> {
    enumerate()
}

/// Clic en el dock: restaura si está minimizada, minimiza si ya está al frente,
/// o la trae al frente en cualquier otro caso.
#[tauri::command]
pub async fn activate_window(hwnd: i64) {
    let h = hwnd_from(hwnd);
    unsafe {
        if !IsWindow(Some(h)).as_bool() {
            return;
        }
        if IsIconic(h).as_bool() {
            let _ = ShowWindow(h, SW_RESTORE);
            let _ = SetForegroundWindow(h);
        } else if LAST_FOREGROUND.load(Ordering::Relaxed) == hwnd as isize {
            let _ = ShowWindow(h, SW_MINIMIZE);
        } else {
            let _ = SetForegroundWindow(h);
        }
    }
}

fn key(vk: VIRTUAL_KEY, flags: KEYBD_EVENT_FLAGS) -> INPUT {
    INPUT {
        r#type: INPUT_KEYBOARD,
        Anonymous: INPUT_0 { ki: KEYBDINPUT { wVk: vk, wScan: 0, dwFlags: flags, time: 0, dwExtraInfo: 0 } },
    }
}

/// Pulsa Win (+ otra tecla opcional), como si lo hiciera el usuario.
fn press_win(with: Option<VIRTUAL_KEY>) {
    let down = KEYBD_EVENT_FLAGS(0);
    let mut inputs = vec![key(VK_LWIN, down)];
    if let Some(k) = with {
        inputs.push(key(k, down));
        inputs.push(key(k, KEYEVENTF_KEYUP));
    }
    inputs.push(key(VK_LWIN, KEYEVENTF_KEYUP));
    unsafe {
        SendInput(&inputs, std::mem::size_of::<INPUT>() as i32);
    }
}

/// ¿El menú Inicio (o la búsqueda) está abierto? Cuándo se cerró por última vez.
static START_OPEN: AtomicBool = AtomicBool::new(false);
static START_CLOSED_AT: Mutex<Option<Instant>> = Mutex::new(None);

/// ¿Es la ventana del menú Inicio? En Windows 11 es una CoreWindow de
/// StartMenuExperienceHost o, en versiones recientes, de SearchHost.
pub fn is_start_menu(h: HWND) -> bool {
    unsafe {
        let mut class = [0u16; 64];
        let n = GetClassNameW(h, &mut class) as usize;
        if String::from_utf16_lossy(&class[..n]) != "Windows.UI.Core.CoreWindow" {
            return false;
        }
        let mut pid = 0u32;
        GetWindowThreadProcessId(h, Some(&mut pid));
        let exe = exe_path(pid).to_lowercase();
        exe.ends_with(r"\startmenuexperiencehost.exe") || exe.ends_with(r"\searchhost.exe")
    }
}

/// Lo llama el vigilante de ventanas cada vez que cambia la ventana activa.
/// Apps que dibujan contenido en la franja de arriba (pestañas, barra de
/// direcciones, menús): con estas el Island se aparta al llegar arriba. Con una
/// barra de título normal no estorba, así que se queda.
const TOP_BAR_APPS: &[&str] = &[
    "chrome.exe",
    "msedge.exe",
    "brave.exe",
    "firefox.exe",
    "opera.exe",
    "vivaldi.exe",
    "arc.exe",
    "zen.exe",
    "windowsterminal.exe",
    "code.exe",
    "cursor.exe",
    "notion.exe",
    "obsidian.exe",
    "figma.exe",
    "spotify.exe",
    "discord.exe",
    "slack.exe",
];

pub fn uses_top_bar(h: HWND) -> bool {
    unsafe {
        let mut pid = 0u32;
        GetWindowThreadProcessId(h, Some(&mut pid));
        let exe = exe_path(pid).to_lowercase();
        let name = exe.rsplit('\\').next().unwrap_or_default();
        TOP_BAR_APPS.contains(&name)
    }
}

pub fn note_foreground(h: HWND) {
    if is_start_menu(h) {
        START_OPEN.store(true, Ordering::SeqCst);
    } else if START_OPEN.swap(false, Ordering::SeqCst) {
        if let Ok(mut t) = START_CLOSED_AT.lock() {
            *t = Some(Instant::now());
        }
    }
}

/// Abre o cierra el menú Inicio simulando la tecla Windows (sin la barra nativa
/// no hay botón). Al pulsar el botón del dock con Inicio abierto, el propio clic
/// ya lo cierra (Windows lo cierra al pulsar fuera); si se enviara la tecla
/// Windows se volvería a abrir. Por eso, si se acaba de cerrar, no se hace nada.
#[tauri::command]
pub async fn open_start_menu() {
    let just_closed =
        START_CLOSED_AT.lock().ok().and_then(|t| *t).is_some_and(|t| t.elapsed() < Duration::from_millis(600));
    if just_closed && !is_start_menu(unsafe { GetForegroundWindow() }) {
        return;
    }
    press_win(None);
}

/// Paneles de Windows para la zona de estado del dock:
/// "quick" = Configuración rápida (Win+A), "notifications" = notificaciones y calendario (Win+N).
#[tauri::command]
pub async fn open_shell_flyout(kind: String) -> Result<(), String> {
    let k = match kind.as_str() {
        "quick" => 0x41,
        "notifications" => 0x4E,
        _ => return Err("panel desconocido".into()),
    };
    press_win(Some(VIRTUAL_KEY(k)));
    Ok(())
}

/// Monitor en el que está un dock (para que muestre solo las ventanas de ese monitor).
#[tauri::command]
pub fn dock_monitor(window: tauri::WebviewWindow) -> Result<i64, String> {
    let h = window.hwnd().map_err(|e| e.to_string())?;
    Ok(monitor_of(HWND(h.0)))
}

#[tauri::command]
pub async fn close_window(hwnd: i64) {
    unsafe {
        let _ = PostMessageW(Some(hwnd_from(hwnd)), WM_CLOSE, WPARAM(0), LPARAM(0));
    }
}
