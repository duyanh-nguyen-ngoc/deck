//! Sliding-window PIN rate limiter with global rotation trigger.

use std::collections::HashMap;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct RateLimitResult {
    pub allowed: bool,
    pub retry_after_sec: Option<u64>,
}

#[derive(Debug)]
pub struct PinRateLimiter {
    max_per_ip: usize,
    max_global: usize,
    window_ms: u64,
    failures: HashMap<String, Vec<u64>>,
    global_failures: usize,
}

impl PinRateLimiter {
    pub fn new(max_per_ip: usize, max_global: usize, window_ms: u64) -> Self {
        Self {
            max_per_ip,
            max_global,
            window_ms,
            failures: HashMap::new(),
            global_failures: 0,
        }
    }

    pub fn default_limits() -> Self {
        Self::new(5, 20, 60_000)
    }

    fn recent(&mut self, ip: &str, now: u64) -> usize {
        let window = self.window_ms;
        let entry = self.failures.entry(ip.to_string()).or_default();
        entry.retain(|at| now.saturating_sub(*at) < window);
        entry.len()
    }

    pub fn check(&mut self, ip: &str, now: u64) -> RateLimitResult {
        let count = self.recent(ip, now);
        if count < self.max_per_ip {
            return RateLimitResult {
                allowed: true,
                retry_after_sec: None,
            };
        }

        let timestamps = &self.failures[ip];
        let oldest = *timestamps.first().unwrap_or(&now);
        let retry = self
            .window_ms
            .saturating_sub(now.saturating_sub(oldest))
            .div_ceil(1000);
        RateLimitResult {
            allowed: false,
            retry_after_sec: Some(retry.max(1)),
        }
    }

    pub fn record_failure(&mut self, ip: &str, now: u64) -> bool {
        self.recent(ip, now);
        self.failures.entry(ip.to_string()).or_default().push(now);
        self.global_failures += 1;
        if self.global_failures >= self.max_global {
            self.global_failures = 0;
            true
        } else {
            false
        }
    }

    pub fn record_success(&mut self, ip: &str) {
        self.failures.remove(ip);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn blocks_sixth_failure_and_expires_window() {
        let mut limiter = PinRateLimiter::default_limits();
        for i in 0..5 {
            assert!(limiter.check("ip", 1000).allowed);
            assert!(!limiter.record_failure("ip", 1000 + i));
        }
        assert!(!limiter.check("ip", 1004).allowed);
        assert!(limiter.check("ip", 61_000).allowed);
    }

    #[test]
    fn rotates_after_twenty_global_failures() {
        let mut limiter = PinRateLimiter::default_limits();
        let mut rotate = false;
        for i in 0..20 {
            rotate = limiter.record_failure(&format!("ip-{}", i), 1000);
        }
        assert!(rotate);
        assert!(!limiter.record_failure("next", 1000));
    }

    #[test]
    fn success_clears_ip_window() {
        let mut limiter = PinRateLimiter::default_limits();
        for _ in 0..5 {
            limiter.record_failure("ip", 1000);
        }
        assert!(!limiter.check("ip", 1000).allowed);
        limiter.record_success("ip");
        assert!(limiter.check("ip", 1000).allowed);
    }
}
