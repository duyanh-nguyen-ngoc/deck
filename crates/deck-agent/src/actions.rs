//! Sequential action runner with bounded macros.

use std::sync::Arc;

use async_trait::async_trait;
use deck_core::schema::Action;

use crate::platform::win32::keys::parse_hotkey;
use crate::platform::{Platform, VolumeChange};

pub const MAX_MACRO_DEPTH: usize = 3;
pub const MAX_MACRO_STEPS: usize = 25;

#[async_trait]
pub trait ActionSink: Send + Sync {
    async fn navigate(&self, page: &str);
    async fn plugin_action(&self, plugin: &str, action: &str);
}

pub struct NoopActionSink;

#[async_trait]
impl ActionSink for NoopActionSink {
    async fn navigate(&self, _page: &str) {}
    async fn plugin_action(&self, _plugin: &str, _action: &str) {}
}

pub struct ActionRunner {
    platform: Arc<dyn Platform>,
    sink: Arc<dyn ActionSink>,
}

impl ActionRunner {
    pub fn new(platform: Arc<dyn Platform>, sink: Arc<dyn ActionSink>) -> Self {
        Self { platform, sink }
    }

    pub async fn run(&self, action: &Action, depth: usize) -> anyhow::Result<()> {
        match action {
            Action::Open { target } => self.platform.open_target(target).await,
            Action::Hotkey { keys } => {
                let chord = parse_hotkey(keys).map_err(anyhow::Error::msg)?;
                self.platform.send_hotkey(chord).await
            }
            Action::Type { text } => self.platform.type_text(text).await,
            Action::Shell { command } => self.platform.run_shell(command).await,
            Action::Media { command } => self.platform.media_command(command).await,
            Action::Volume { command } => {
                let command: &'static str = match command.as_str() {
                    "up" => "up",
                    "down" => "down",
                    "mute" => "mute",
                    _ => return Err(anyhow::anyhow!("unsupported volume command")),
                };
                self.platform
                    .set_volume(VolumeChange::Command(command))
                    .await
            }
            Action::Lock => self.platform.lock_screen().await,
            Action::Screenshot { mode } => self.platform.take_screenshot(mode.as_deref()).await,
            Action::Page { page } => {
                self.sink.navigate(page).await;
                Ok(())
            }
            Action::Macro { steps } => {
                if depth >= MAX_MACRO_DEPTH {
                    return Err(anyhow::anyhow!("macro depth limit exceeded"));
                }
                if steps.len() > MAX_MACRO_STEPS {
                    return Err(anyhow::anyhow!("macro step limit exceeded"));
                }
                for step in steps {
                    Box::pin(self.run(&step.action, depth + 1)).await?;
                    let delay = step.delay_ms.unwrap_or(0).clamp(0, 10_000);
                    if delay > 0 {
                        tokio::time::sleep(std::time::Duration::from_millis(delay)).await;
                    }
                }
                Ok(())
            }
            Action::Plugin { plugin, action, .. } => {
                self.sink.plugin_action(plugin, action).await;
                Ok(())
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::platform::NullPlatform;
    use deck_core::schema::MacroStep;

    fn runner() -> ActionRunner {
        ActionRunner::new(Arc::new(NullPlatform), Arc::new(NoopActionSink))
    }

    #[tokio::test]
    async fn runs_macro_steps_in_order() {
        let action = Action::Macro {
            steps: vec![
                MacroStep {
                    action: Action::Lock,
                    delay_ms: None,
                },
                MacroStep {
                    action: Action::Hotkey {
                        keys: "ctrl+c".into(),
                    },
                    delay_ms: None,
                },
            ],
        };
        assert!(runner().run(&action, 0).await.is_ok());
    }

    #[tokio::test]
    async fn enforces_depth_and_step_limits() {
        let nested = Action::Macro {
            steps: vec![MacroStep {
                action: Action::Macro {
                    steps: vec![MacroStep {
                        action: Action::Macro {
                            steps: vec![MacroStep {
                                action: Action::Macro {
                                    steps: vec![MacroStep {
                                        action: Action::Lock,
                                        delay_ms: None,
                                    }],
                                },
                                delay_ms: None,
                            }],
                        },
                        delay_ms: None,
                    }],
                },
                delay_ms: None,
            }],
        };
        assert!(runner().run(&nested, 0).await.is_err());

        let steps = (0..MAX_MACRO_STEPS + 1)
            .map(|_| MacroStep {
                action: Action::Lock,
                delay_ms: None,
            })
            .collect();
        let too_many = Action::Macro { steps };
        assert!(runner().run(&too_many, 0).await.is_err());
    }
}
