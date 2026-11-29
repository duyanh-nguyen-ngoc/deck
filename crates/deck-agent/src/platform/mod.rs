//! OS boundary for every machine-affecting operation.

use async_trait::async_trait;
use deck_core::schema::{AppInfo, MediaState, ProcessInfo};

use crate::platform::win32::keys::KeyChord;

pub mod win32;

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct VolumeState {
    pub level: u32,
    pub muted: bool,
}

#[derive(Debug, Clone, Copy)]
pub enum VolumeChange {
    Command(&'static str),
    Level(u32),
}

#[async_trait]
pub trait Platform: Send + Sync {
    fn id(&self) -> &'static str;
    async fn send_hotkey(&self, chord: KeyChord) -> anyhow::Result<()>;
    async fn type_text(&self, text: &str) -> anyhow::Result<()>;
    async fn lock_screen(&self) -> anyhow::Result<()>;
    async fn open_target(&self, target: &str) -> anyhow::Result<()>;
    async fn run_shell(&self, command: &str) -> anyhow::Result<()>;
    async fn take_screenshot(&self, mode: Option<&str>) -> anyhow::Result<()>;
    async fn media_command(&self, command: &str) -> anyhow::Result<()>;
    async fn read_media(&self) -> anyhow::Result<Option<MediaState>>;
    async fn read_volume(&self) -> anyhow::Result<Option<VolumeState>>;
    async fn set_volume(&self, change: VolumeChange) -> anyhow::Result<()>;
    async fn list_apps(&self) -> anyhow::Result<Vec<AppInfo>>;
    async fn get_app_icon(&self, id: &str) -> anyhow::Result<Option<String>>;
    async fn top_processes(&self, sort: &str) -> anyhow::Result<Vec<ProcessInfo>>;
    async fn net_counters(&self) -> anyhow::Result<Option<(u64, u64)>>;
}

/// No-op platform used in unit tests and on unsupported hosts.
pub struct NullPlatform;

#[async_trait]
impl Platform for NullPlatform {
    fn id(&self) -> &'static str {
        "null"
    }
    async fn send_hotkey(&self, _chord: KeyChord) -> anyhow::Result<()> {
        Ok(())
    }
    async fn type_text(&self, _text: &str) -> anyhow::Result<()> {
        Ok(())
    }
    async fn lock_screen(&self) -> anyhow::Result<()> {
        Ok(())
    }
    async fn open_target(&self, _target: &str) -> anyhow::Result<()> {
        Ok(())
    }
    async fn run_shell(&self, _command: &str) -> anyhow::Result<()> {
        Ok(())
    }
    async fn take_screenshot(&self, _mode: Option<&str>) -> anyhow::Result<()> {
        Ok(())
    }
    async fn media_command(&self, _command: &str) -> anyhow::Result<()> {
        Ok(())
    }
    async fn read_media(&self) -> anyhow::Result<Option<MediaState>> {
        Ok(None)
    }
    async fn read_volume(&self) -> anyhow::Result<Option<VolumeState>> {
        Ok(None)
    }
    async fn set_volume(&self, _change: VolumeChange) -> anyhow::Result<()> {
        Ok(())
    }
    async fn list_apps(&self) -> anyhow::Result<Vec<AppInfo>> {
        Ok(Vec::new())
    }
    async fn get_app_icon(&self, _id: &str) -> anyhow::Result<Option<String>> {
        Ok(None)
    }
    async fn top_processes(&self, _sort: &str) -> anyhow::Result<Vec<ProcessInfo>> {
        Ok(Vec::new())
    }
    async fn net_counters(&self) -> anyhow::Result<Option<(u64, u64)>> {
        Ok(None)
    }
}
