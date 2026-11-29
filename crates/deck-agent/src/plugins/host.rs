//! Isolated child-process host for code plugins over NDJSON stdio.

use std::collections::VecDeque;
use std::io::{BufRead, BufReader, Write};
use std::path::Path;
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{mpsc, Mutex};
use std::time::Duration;

pub const LOG_LIMIT: usize = 200;
pub const CALL_TIMEOUT: Duration = Duration::from_secs(10);

pub struct PluginHost {
    child: Mutex<Child>,
    stdin: Mutex<ChildStdin>,
    lines: mpsc::Receiver<String>,
    logs: Mutex<VecDeque<String>>,
    next_id: AtomicU64,
}

impl PluginHost {
    pub fn start(plugin_dir: &Path, main: &str, plugin_id: &str) -> Result<Self, String> {
        let entry = plugin_dir.join(main);
        let mut child = Command::new("node")
            .arg(entry)
            .current_dir(plugin_dir)
            .env_clear()
            .env("PATH", std::env::var("PATH").unwrap_or_default())
            .env("DECK_PLUGIN_ID", plugin_id)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
            .map_err(|error| error.to_string())?;

        let stdin = child
            .stdin
            .take()
            .ok_or_else(|| "missing plugin stdin".to_string())?;
        let stdout = child
            .stdout
            .take()
            .ok_or_else(|| "missing plugin stdout".to_string())?;
        let (sender, receiver) = mpsc::channel();

        std::thread::spawn(move || {
            let mut reader = BufReader::new(stdout);
            loop {
                let mut line = String::new();
                match reader.read_line(&mut line) {
                    Ok(0) | Err(_) => break,
                    Ok(_) => {
                        if sender.send(line).is_err() {
                            break;
                        }
                    }
                }
            }
        });

        Ok(Self {
            child: Mutex::new(child),
            stdin: Mutex::new(stdin),
            lines: receiver,
            logs: Mutex::new(VecDeque::with_capacity(LOG_LIMIT)),
            next_id: AtomicU64::new(0),
        })
    }

    pub fn call(
        &self,
        method: &str,
        params: serde_json::Value,
    ) -> Result<serde_json::Value, String> {
        let id = self.next_id.fetch_add(1, Ordering::Relaxed) + 1;
        let request = serde_json::json!({"id": id, "method": method, "params": params});

        {
            let mut stdin = self.stdin.lock().map_err(|error| error.to_string())?;
            writeln!(stdin, "{}", request).map_err(|error| error.to_string())?;
            stdin.flush().map_err(|error| error.to_string())?;
        }

        loop {
            let line = self
                .lines
                .recv_timeout(CALL_TIMEOUT)
                .map_err(|error| error.to_string())?;
            let trimmed = line.trim();
            if trimmed.is_empty() {
                continue;
            }
            let response: serde_json::Value = match serde_json::from_str(trimmed) {
                Ok(value) => value,
                Err(_) => {
                    if let Ok(mut logs) = self.logs.lock() {
                        if logs.len() >= LOG_LIMIT {
                            logs.pop_front();
                        }
                        logs.push_back(trimmed.to_string());
                    }
                    continue;
                }
            };

            if response.get("id").and_then(serde_json::Value::as_u64) != Some(id) {
                continue;
            }

            if response.get("ok") == Some(&serde_json::Value::Bool(true)) {
                return Ok(response
                    .get("data")
                    .cloned()
                    .unwrap_or(serde_json::Value::Null));
            }
            return Err(response
                .get("error")
                .and_then(serde_json::Value::as_str)
                .unwrap_or("plugin call failed")
                .to_string());
        }
    }

    pub fn logs(&self) -> Vec<String> {
        self.logs
            .lock()
            .map(|logs| logs.iter().cloned().collect())
            .unwrap_or_default()
    }

    pub fn stop(&self) {
        if let Ok(mut child) = self.child.lock() {
            let _ = child.kill();
            let _ = child.wait();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    #[test]
    fn fixture_plugin_answers_rpc_and_stops() {
        let dir = std::env::temp_dir().join(format!("deck-plugin-host-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        fs::write(
            dir.join("main.mjs"),
            "import readline from 'node:readline'; const rl=readline.createInterface({input:process.stdin}); rl.on('line', line => { const req=JSON.parse(line); process.stdout.write(JSON.stringify({id:req.id,ok:true,data:{echo:req.method}})+'\\n'); });",
        )
        .unwrap();

        let host = PluginHost::start(&dir, "main.mjs", "dev.test.fixture").unwrap();
        let result = host.call("provide", serde_json::json!({})).unwrap();
        assert_eq!(result["echo"], "provide");
        host.stop();
        fs::remove_dir_all(dir).unwrap();
    }
}
