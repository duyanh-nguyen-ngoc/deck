//! 2-second telemetry with a 450-sample ring buffer.

use std::collections::VecDeque;

use deck_core::schema::{ProcessInfo, StatsHistory, SystemStats};
use sysinfo::{Networks, System};

pub const MAX_SAMPLES: usize = 450;
pub const SAMPLE_INTERVAL_MS: u64 = 2_000;

#[derive(Debug)]
pub struct RingBuffer<T> {
    items: VecDeque<T>,
    capacity: usize,
}

impl<T> RingBuffer<T> {
    pub fn new(capacity: usize) -> Self {
        Self {
            items: VecDeque::with_capacity(capacity),
            capacity,
        }
    }

    pub fn push(&mut self, value: T) {
        if self.items.len() >= self.capacity {
            self.items.pop_front();
        }
        self.items.push_back(value);
    }

    pub fn window(&self, seconds: u64) -> Vec<T>
    where
        T: Clone,
    {
        let count = ((seconds * 1000) / SAMPLE_INTERVAL_MS) as usize;
        self.items
            .iter()
            .rev()
            .take(count)
            .cloned()
            .collect::<Vec<_>>()
            .into_iter()
            .rev()
            .collect()
    }

    pub fn values(&self) -> Vec<T>
    where
        T: Clone,
    {
        self.items.iter().cloned().collect()
    }
}

pub fn top_processes(sort: &str) -> Vec<ProcessInfo> {
    let mut system = System::new_all();
    system.refresh_all();

    let mut processes: Vec<ProcessInfo> = system
        .processes()
        .iter()
        .map(|(pid, process)| ProcessInfo {
            pid: pid.as_u32(),
            name: process.name().to_string_lossy().to_string(),
            cpu: process.cpu_usage() as f64,
            memory: process.memory() as f64 / 1024.0 / 1024.0,
        })
        .collect();

    if sort == "memory" {
        processes.sort_by(|a, b| b.memory.total_cmp(&a.memory));
    } else {
        processes.sort_by(|a, b| b.cpu.total_cmp(&a.cpu));
    }
    processes.truncate(15);
    processes
}

pub fn net_counters() -> Option<(u64, u64)> {
    let mut networks = Networks::new_with_refreshed_list();
    networks.refresh(true);

    let mut received = 0u64;
    let mut transmitted = 0u64;
    for (name, data) in networks.iter() {
        let lower = name.to_ascii_lowercase();
        if lower.contains("loopback") || lower.starts_with("lo") {
            continue;
        }
        received += data.received();
        transmitted += data.transmitted();
    }
    Some((received, transmitted))
}

pub struct StatsService {
    system: System,
    cpu: RingBuffer<f64>,
    memory: RingBuffer<f64>,
    rx: RingBuffer<f64>,
    tx: RingBuffer<f64>,
    previous_net: Option<(u64, u64)>,
    previous_at: std::time::Instant,
}

impl StatsService {
    pub fn new() -> Self {
        Self {
            system: System::new_all(),
            cpu: RingBuffer::new(MAX_SAMPLES),
            memory: RingBuffer::new(MAX_SAMPLES),
            rx: RingBuffer::new(MAX_SAMPLES),
            tx: RingBuffer::new(MAX_SAMPLES),
            previous_net: None,
            previous_at: std::time::Instant::now(),
        }
    }

    /// Refresh CPU usage twice so sysinfo computes a real delta.
    pub async fn refresh_cpu(&mut self) {
        self.system.refresh_cpu_usage();
        tokio::time::sleep(std::time::Duration::from_millis(200)).await;
        self.system.refresh_cpu_usage();
    }

    pub fn sample(&mut self) -> SystemStats {
        let now = std::time::Instant::now();
        let elapsed = now
            .duration_since(self.previous_at)
            .as_secs_f64()
            .max(0.001);
        self.previous_at = now;

        let cpu = self.system.global_cpu_usage() as f64;
        let total = self.system.total_memory();
        let used = self.system.used_memory();
        let memory_percent = if total > 0 {
            used as f64 / total as f64 * 100.0
        } else {
            0.0
        };

        let current_net = net_counters();
        let (rx_rate, tx_rate) = match (current_net, self.previous_net) {
            (Some((rx, tx)), Some((old_rx, old_tx))) => {
                let rx_delta = rx.saturating_sub(old_rx) as f64;
                let tx_delta = tx.saturating_sub(old_tx) as f64;
                (rx_delta / elapsed, tx_delta / elapsed)
            }
            _ => (0.0, 0.0),
        };
        self.previous_net = current_net;

        self.cpu.push(cpu);
        self.memory.push(memory_percent);
        self.rx.push(rx_rate);
        self.tx.push(tx_rate);

        SystemStats {
            at: chrono::Utc::now().timestamp_millis(),
            cpu,
            memory: deck_core::schema::MemoryStats {
                used,
                total,
                percent: memory_percent,
            },
            gpu: None,
            network: deck_core::schema::NetworkStats {
                rx_per_sec: rx_rate,
                tx_per_sec: tx_rate,
            },
            uptime_sec: System::uptime() as f64,
            history: Some(StatsHistory {
                cpu: self.cpu.window(900),
                memory: self.memory.window(900),
                rx_per_sec: self.rx.window(900),
                tx_per_sec: self.tx.window(900),
            }),
        }
    }
}

impl Default for StatsService {
    fn default() -> Self {
        Self::new()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ring_buffer_caps_and_slices() {
        let mut buffer = RingBuffer::new(450);
        for i in 0..500 {
            buffer.push(i);
        }
        assert_eq!(buffer.values().len(), 450);
        assert_eq!(buffer.values()[0], 50);
        assert_eq!(buffer.window(60).len(), 30);
        assert_eq!(buffer.window(900).len(), 450);
    }

    #[test]
    fn telemetry_returns_sane_values() {
        let processes = top_processes("cpu");
        assert!(processes.len() <= 15);
        let counters = net_counters();
        assert!(counters.is_some());
    }
}
