//! Native Win32 system tray host: single instance, tray menu, message loop.

use std::sync::{Arc, Mutex};

use windows::core::PCWSTR;
use windows::Win32::Foundation::{
    GetLastError, ERROR_ALREADY_EXISTS, HINSTANCE, HWND, LPARAM, LRESULT, WPARAM,
};
use windows::Win32::System::Threading::CreateMutexW;
use windows::Win32::UI::Shell::{
    ShellExecuteW, Shell_NotifyIconW, NIM_ADD, NIM_DELETE, NOTIFYICONDATAW,
};
use windows::Win32::UI::WindowsAndMessaging::{
    AppendMenuW, CreatePopupMenu, CreateWindowExW, DefWindowProcW, DispatchMessageW, GetCursorPos,
    GetMessageW, LoadIconW, PostQuitMessage, RegisterClassW, SetForegroundWindow, TrackPopupMenu,
    TranslateMessage, MF_STRING, MSG, TRACK_POPUP_MENU_FLAGS, WM_APP, WM_CLOSE, WM_COMMAND,
    WM_DESTROY, WM_LBUTTONDBLCLK, WM_RBUTTONUP, WNDCLASSW, WS_OVERLAPPEDWINDOW,
};

use crate::server;
use deck_core::config::data_dir;

const TRAY_CALLBACK: u32 = WM_APP + 1;
const ID_MANAGE: u16 = 1001;
const ID_PAIR: u16 = 1002;
const ID_RESTART: u16 = 1003;
const ID_STARTUP: u16 = 1004;
const ID_LOGS: u16 = 1005;
const ID_QUIT: u16 = 1006;

struct TrayState {
    port: u16,
    startup_enabled: std::sync::atomic::AtomicBool,
}

static TRAY_STATE: Mutex<Option<Arc<TrayState>>> = Mutex::new(None);

fn wide(text: &str) -> Vec<u16> {
    text.encode_utf16().chain(std::iter::once(0)).collect()
}

fn open_url(url: &str) {
    unsafe {
        let verb = wide("open");
        let target = wide(url);
        let _ = ShellExecuteW(
            None,
            PCWSTR(verb.as_ptr()),
            PCWSTR(target.as_ptr()),
            None,
            None,
            windows::Win32::UI::WindowsAndMessaging::SHOW_WINDOW_CMD(1),
        );
    }
}

unsafe extern "system" fn wnd_proc(
    hwnd: HWND,
    message: u32,
    wparam: WPARAM,
    lparam: LPARAM,
) -> LRESULT {
    match message {
        TRAY_CALLBACK => {
            let state = match TRAY_STATE.lock().ok().and_then(|guard| guard.clone()) {
                Some(state) => state.clone(),
                None => return LRESULT(0),
            };
            match lparam.0 as u32 {
                WM_RBUTTONUP => {
                    let mut point = std::mem::zeroed();
                    let _ = GetCursorPos(&mut point);
                    let menu = CreatePopupMenu().unwrap_or_default();
                    let _ = AppendMenuW(
                        menu,
                        MF_STRING,
                        ID_MANAGE as usize,
                        PCWSTR(wide("Open Management UI").as_ptr()),
                    );
                    let _ = AppendMenuW(
                        menu,
                        MF_STRING,
                        ID_PAIR as usize,
                        PCWSTR(wide("Pair a Phone...").as_ptr()),
                    );
                    let _ = AppendMenuW(
                        menu,
                        MF_STRING,
                        ID_RESTART as usize,
                        PCWSTR(wide("Restart Agent").as_ptr()),
                    );
                    let _ = AppendMenuW(
                        menu,
                        MF_STRING,
                        ID_STARTUP as usize,
                        PCWSTR(wide("Start with Windows").as_ptr()),
                    );
                    let _ = AppendMenuW(
                        menu,
                        MF_STRING,
                        ID_LOGS as usize,
                        PCWSTR(wide("Open Logs Folder").as_ptr()),
                    );
                    let _ = AppendMenuW(
                        menu,
                        MF_STRING,
                        ID_QUIT as usize,
                        PCWSTR(wide("Quit").as_ptr()),
                    );
                    let _ = SetForegroundWindow(hwnd);
                    let _ = TrackPopupMenu(
                        menu,
                        TRACK_POPUP_MENU_FLAGS(0),
                        point.x,
                        point.y,
                        None,
                        hwnd,
                        None,
                    );
                }
                WM_LBUTTONDBLCLK => open_url(&format!("http://localhost:{}/manage/", state.port)),
                _ => {}
            }
            LRESULT(0)
        }
        WM_COMMAND => {
            match wparam.0 as u16 {
                ID_MANAGE => {
                    if let Some(state) = TRAY_STATE.lock().ok().and_then(|guard| guard.clone()) {
                        open_url(&format!("http://localhost:{}/manage/", state.port));
                    }
                }
                ID_PAIR => open_url("http://localhost:7420/manage/"),
                ID_RESTART => {}
                ID_STARTUP => toggle_startup(),
                ID_LOGS => {
                    let logs = data_dir().join("logs");
                    let _ = std::process::Command::new("explorer.exe").arg(logs).spawn();
                }
                ID_QUIT => PostQuitMessage(0),
                _ => {}
            }
            LRESULT(0)
        }
        WM_DESTROY => {
            PostQuitMessage(0);
            LRESULT(0)
        }
        WM_CLOSE => {
            PostQuitMessage(0);
            LRESULT(0)
        }
        _ => DefWindowProcW(hwnd, message, wparam, lparam),
    }
}

fn toggle_startup() {
    use winreg::enums::HKEY_CURRENT_USER;
    use winreg::RegKey;

    let key = RegKey::predef(HKEY_CURRENT_USER);
    let run = match key.open_subkey_with_flags(
        r"Software\Microsoft\Windows\CurrentVersion\Run",
        winreg::enums::KEY_READ | winreg::enums::KEY_WRITE,
    ) {
        Ok(key) => key,
        Err(_) => return,
    };

    const VALUE: &str = "Deck";
    let exists = run.get_value::<String, _>(VALUE).is_ok();
    if exists {
        let _ = run.delete_value(VALUE);
    } else if let Ok(exe) = std::env::current_exe() {
        let _ = run.set_value(VALUE, &format!("\"{}\"", exe.to_string_lossy()));
    }

    if let Some(state) = TRAY_STATE.lock().ok().and_then(|guard| guard.clone()) {
        state
            .startup_enabled
            .store(!exists, std::sync::atomic::Ordering::Relaxed);
    }
}

fn single_instance() -> bool {
    unsafe {
        let name = wide("Local\\DeckAgentSingleInstance");
        let handle = CreateMutexW(None, true, PCWSTR(name.as_ptr()));
        if handle.is_err() {
            return true;
        }
        GetLastError() != ERROR_ALREADY_EXISTS
    }
}

pub fn run(port: u16) -> anyhow::Result<()> {
    if !single_instance() {
        open_url(&format!("http://localhost:{}/manage/", port));
        return Ok(());
    }

    let state = Arc::new(TrayState {
        port,
        startup_enabled: std::sync::atomic::AtomicBool::new(false),
    });
    if let Ok(mut guard) = TRAY_STATE.lock() {
        *guard = Some(state.clone());
    }

    let agent_state = Arc::new(server::AppState::new(data_dir(), port));
    let server_port = port;
    std::thread::spawn(move || {
        let runtime = tokio::runtime::Builder::new_multi_thread()
            .enable_all()
            .build()
            .expect("failed to build server runtime");
        runtime.block_on(async {
            let _ = server::run_server(agent_state, server_port).await;
        });
    });

    unsafe {
        let class_name = wide("DeckTrayWindowClass");
        let mut class: WNDCLASSW = std::mem::zeroed();
        class.lpfnWndProc = Some(wnd_proc);
        class.hInstance = HINSTANCE::default();
        class.lpszClassName = PCWSTR(class_name.as_ptr());
        RegisterClassW(&class);

        let window_name = wide("DeckTrayHiddenWindow");
        let hwnd = CreateWindowExW(
            Default::default(),
            PCWSTR(class_name.as_ptr()),
            PCWSTR(window_name.as_ptr()),
            WS_OVERLAPPEDWINDOW,
            0,
            0,
            0,
            0,
            None,
            None,
            None,
            None,
        )?;

        let mut icon: NOTIFYICONDATAW = std::mem::zeroed();
        icon.cbSize = std::mem::size_of::<NOTIFYICONDATAW>() as u32;
        icon.hWnd = hwnd;
        icon.uID = 1;
        icon.uFlags = windows::Win32::UI::Shell::NIF_ICON
            | windows::Win32::UI::Shell::NIF_MESSAGE
            | windows::Win32::UI::Shell::NIF_TIP;
        icon.uCallbackMessage = TRAY_CALLBACK;
        icon.hIcon = LoadIconW(None, PCWSTR(32512 as *const u16)).unwrap_or_default();
        let tip = wide("Deck — Running");
        for (index, value) in tip.iter().take(icon.szTip.len()).enumerate() {
            icon.szTip[index] = *value;
        }
        let _ = Shell_NotifyIconW(NIM_ADD, &icon);

        let mut message = MSG::default();
        while GetMessageW(&mut message, None, 0, 0).as_bool() {
            let _ = TranslateMessage(&message);
            DispatchMessageW(&message);
        }

        let _ = Shell_NotifyIconW(NIM_DELETE, &icon);
    }

    Ok(())
}
