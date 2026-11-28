#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::sync::Arc;

use deck_agent::{doctor, net, server, tray};
use deck_core::config::data_dir;

fn main() -> anyhow::Result<()> {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let port = args
        .iter()
        .position(|arg| arg == "--port")
        .and_then(|index| args.get(index + 1))
        .and_then(|value| value.parse::<u16>().ok())
        .unwrap_or(7420);

    let cli_mode = args
        .iter()
        .any(|arg| arg == "doctor" || arg == "--headless" || arg == "--port");

    if cli_mode {
        #[cfg(windows)]
        {
            use windows::Win32::System::Console::{AttachConsole, ATTACH_PARENT_PROCESS};
            let _ = unsafe { AttachConsole(ATTACH_PARENT_PROCESS) };
        }

        if args.iter().any(|arg| arg == "doctor") {
            doctor::run(port);
            return Ok(());
        }
    }

    if cli_mode {
        let runtime = tokio::runtime::Builder::new_multi_thread()
            .enable_all()
            .build()?;
        runtime.block_on(async {
            let state = Arc::new(server::AppState::new(data_dir(), port));
            let pin = state.pairing.lock().await.get_pin().to_string();
            net::print_pairing_banner(port, &pin);
            let _ = server::run_server(state, port).await;
        });
        Ok(())
    } else {
        tray::run(port)
    }
}
