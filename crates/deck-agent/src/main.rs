use std::sync::Arc;

use deck_agent::{net, server};
use deck_core::config::data_dir;

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let port = args
        .iter()
        .position(|arg| arg == "--port")
        .and_then(|index| args.get(index + 1))
        .and_then(|value| value.parse::<u16>().ok())
        .unwrap_or(7420);

    let state = Arc::new(server::AppState::new(data_dir(), port));
    let pin = state.pairing.lock().await.get_pin().to_string();
    net::print_pairing_banner(port, &pin);
    server::run_server(state, port).await
}
