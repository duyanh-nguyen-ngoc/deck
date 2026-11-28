//! Native Win32 platform adapter — no Node.js, no PowerShell, no helper DLL.

pub mod apps;
pub mod audio;
pub mod input;
pub mod keys;
pub mod media;

use std::sync::Arc;

use async_trait::async_trait;
use deck_core::schema::{AppInfo, MediaState, ProcessInfo};

use super::{Platform, VolumeChange, VolumeState};
use keys::KeyChord;

pub struct Win32Platform;

async fn blocking<F, T>(work: F) -> anyhow::Result<T>
where
    F: FnOnce() -> Option<T> + Send + 'static,
    T: Send + 'static,
{
    match tokio::task::spawn_blocking(work).await {
        Ok(Some(value)) => Ok(value),
        Ok(None) => Err(anyhow::anyhow!("native call failed")),
        Err(error) => Err(error.into()),
    }
}

#[async_trait]
impl Platform for Win32Platform {
    fn id(&self) -> &'static str {
        "win32"
    }

    async fn send_hotkey(&self, chord: KeyChord) -> anyhow::Result<()> {
        blocking(move || input::send_chord(chord).ok()).await
    }

    async fn type_text(&self, text: &str) -> anyhow::Result<()> {
        let owned = text.to_string();
        blocking(move || input::type_unicode(&owned).ok()).await
    }

    async fn lock_screen(&self) -> anyhow::Result<()> {
        blocking(|| input::lock().ok()).await
    }

    async fn open_target(&self, target: &str) -> anyhow::Result<()> {
        let target = target.to_string();
        tokio::task::spawn_blocking(move || {
            let _ = std::process::Command::new("cmd")
                .args(["/c", "start", "", &target])
                .spawn();
        });
        Ok(())
    }

    async fn run_shell(&self, command: &str) -> anyhow::Result<()> {
        let command = command.to_string();
        tokio::task::spawn_blocking(move || {
            let _ = std::process::Command::new("powershell.exe")
                .args(["-NoProfile", "-Command", &command])
                .spawn();
        });
        Ok(())
    }

    async fn take_screenshot(&self, _mode: Option<&str>) -> anyhow::Result<()> {
        self.send_hotkey(keys::parse_hotkey("win+shift+s").map_err(anyhow::Error::msg)?)
            .await
    }

    async fn media_command(&self, command: &str) -> anyhow::Result<()> {
        let command = command.to_string();
        match tokio::time::timeout(
            std::time::Duration::from_secs(2),
            blocking(move || media::media_command(&command)),
        )
        .await
        {
            Ok(result) => result,
            Err(_) => Err(anyhow::anyhow!("media command timed out")),
        }
    }

    async fn read_media(&self) -> anyhow::Result<Option<MediaState>> {
        match tokio::time::timeout(
            std::time::Duration::from_secs(2),
            blocking(|| Some(media::read_media())),
        )
        .await
        {
            Ok(Ok(media)) => Ok(media),
            Ok(Err(_)) => Ok(None),
            Err(_) => Ok(None),
        }
    }

    async fn read_volume(&self) -> anyhow::Result<Option<VolumeState>> {
        blocking(audio::read_volume)
            .await
            .map(Some)
            .or_else(|_| Ok(None))
    }

    async fn set_volume(&self, change: VolumeChange) -> anyhow::Result<()> {
        match change {
            VolumeChange::Level(level) => blocking(move || audio::set_volume(level)).await,
            VolumeChange::Command("mute") => blocking(audio::toggle_mute).await,
            VolumeChange::Command("up") => {
                let current = audio::read_volume().map(|v| v.level).unwrap_or(0);
                blocking(move || audio::set_volume(current.saturating_add(5))).await
            }
            VolumeChange::Command("down") => {
                let current = audio::read_volume().map(|v| v.level).unwrap_or(0);
                blocking(move || audio::set_volume(current.saturating_sub(5))).await
            }
            VolumeChange::Command(_) => Err(anyhow::anyhow!("unknown volume command")),
        }
    }

    async fn list_apps(&self) -> anyhow::Result<Vec<AppInfo>> {
        blocking(|| Some(apps::list_apps())).await
    }

    async fn get_app_icon(&self, _id: &str) -> anyhow::Result<Option<String>> {
        Ok(None)
    }

    async fn top_processes(&self, sort: &str) -> anyhow::Result<Vec<ProcessInfo>> {
        let sort = sort.to_string();
        blocking(move || Some(super::super::stats::top_processes(&sort))).await
    }

    async fn net_counters(&self) -> anyhow::Result<Option<(u64, u64)>> {
        blocking(super::super::stats::net_counters)
            .await
            .map(Some)
            .or_else(|_| Ok(None))
    }
}

pub fn shared() -> Arc<dyn Platform> {
    Arc::new(Win32Platform)
}
