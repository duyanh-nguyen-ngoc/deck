//! Loopback/CSRF/WebSocket-Origin guards.

use std::collections::HashMap;

pub const CSRF_HEADER: &str = "x-deck";
pub const CSRF_VALUE: &str = "1";
pub const LOCAL_NAMES: [&str; 3] = ["localhost", "127.0.0.1", "[::1]"];

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Authority<'a> {
    host: &'a str,
    port: u16,
}

pub fn parse_authority(raw: &str) -> Option<Authority<'_>> {
    let value = raw.trim();
    if value.is_empty() {
        return None;
    }

    let (host, port_text) = if value.starts_with('[') {
        let end = value.find(']')?;
        let host = &value[..=end];
        let rest = &value[end + 1..];
        if rest.is_empty() {
            (host, None)
        } else {
            let port = rest.strip_prefix(':')?;
            (host, Some(port))
        }
    } else if let Some(colon) = value.rfind(':') {
        (&value[..colon], Some(&value[colon + 1..]))
    } else {
        (value, None)
    };

    if host.is_empty() || (!host.starts_with('[') && host.contains(':')) {
        return None;
    }

    let port = match port_text {
        Some(text) => text.parse::<u16>().ok()?,
        None => 80,
    };
    if port == 0 {
        return None;
    }
    Some(Authority { host, port })
}

fn authority_allowed(authority: Option<Authority<'_>>, port: u16, allowed: &[String]) -> bool {
    match authority {
        Some(parsed) => {
            parsed.port == port
                && allowed
                    .iter()
                    .any(|name| name.eq_ignore_ascii_case(parsed.host))
        }
        None => false,
    }
}

pub fn host_allowed(host: Option<&str>, port: u16, allowed: &[String]) -> bool {
    authority_allowed(host.and_then(parse_authority), port, allowed)
}

pub fn origin_allowed(origin: Option<&str>, port: u16, allowed: &[String]) -> bool {
    match origin {
        None => true,
        Some(value) => {
            let rest = value.strip_prefix("http://");
            match rest {
                Some(rest) if !rest.contains('/') => {
                    authority_allowed(parse_authority(rest), port, allowed)
                }
                _ => false,
            }
        }
    }
}

#[derive(Debug, Default)]
pub struct RequestHeaders {
    values: HashMap<String, String>,
}

impl RequestHeaders {
    pub fn insert(&mut self, key: &str, value: &str) {
        self.values
            .insert(key.to_ascii_lowercase(), value.to_string());
    }

    pub fn get(&self, key: &str) -> Option<&str> {
        self.values
            .get(&key.to_ascii_lowercase())
            .map(String::as_str)
    }
}

pub fn local_request_error(
    port: u16,
    method: &str,
    headers: &RequestHeaders,
    allowed: &[String],
) -> Option<String> {
    if !host_allowed(headers.get("host"), port, allowed) {
        return Some(format!(
            "Forbidden: Host must be a local interface on port {}",
            port
        ));
    }
    if !origin_allowed(headers.get("origin"), port, allowed) {
        return Some("Forbidden: Origin does not match the local agent".into());
    }

    if matches!(
        method.to_ascii_uppercase().as_str(),
        "POST" | "PUT" | "PATCH" | "DELETE"
    ) {
        if headers.get(CSRF_HEADER) != Some(CSRF_VALUE) {
            return Some("Forbidden: missing x-deck CSRF header".into());
        }
        let content_type = headers
            .get("content-type")
            .unwrap_or("")
            .to_ascii_lowercase();
        if !content_type.starts_with("application/json") {
            return Some("Forbidden: Content-Type must be application/json".into());
        }
    }
    None
}

pub fn ws_origin_allowed(
    origin: Option<&str>,
    host: Option<&str>,
    port: u16,
    allowed_phone_names: &[String],
) -> bool {
    let from_origin = match origin.and_then(|value| value.strip_prefix("http://")) {
        Some(value) if !value.contains('/') => parse_authority(value),
        _ => return false,
    };
    let from_host = host.and_then(parse_authority);

    match (from_origin, from_host) {
        (Some(origin), Some(host)) => {
            origin.host.eq_ignore_ascii_case(host.host)
                && origin.port == port
                && host.port == port
                && allowed_phone_names
                    .iter()
                    .any(|name| name.eq_ignore_ascii_case(origin.host))
        }
        _ => false,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn local() -> Vec<String> {
        LOCAL_NAMES.iter().map(|s| s.to_string()).collect()
    }

    #[test]
    fn rejects_bad_hosts_and_origins() {
        let allowed = local();
        assert!(host_allowed(Some("localhost:7420"), 7420, &allowed));
        assert!(!host_allowed(Some("evil.com:7420"), 7420, &allowed));
        assert!(!host_allowed(Some("localhost:9999"), 7420, &allowed));
        assert!(origin_allowed(None, 7420, &allowed));
        assert!(!origin_allowed(Some("null"), 7420, &allowed));
        assert!(!origin_allowed(
            Some("http://evil.com:7420"),
            7420,
            &allowed
        ));
        assert!(origin_allowed(
            Some("http://127.0.0.1:7420"),
            7420,
            &allowed
        ));
    }

    #[test]
    fn enforces_csrf_and_json_on_mutations() {
        let allowed = local();
        let mut headers = RequestHeaders::default();
        headers.insert("host", "localhost:7420");
        headers.insert("content-type", "application/json");
        assert!(local_request_error(7420, "GET", &headers, &allowed).is_none());
        assert!(local_request_error(7420, "PUT", &headers, &allowed).is_some());
        headers.insert("x-deck", "1");
        assert!(local_request_error(7420, "PUT", &headers, &allowed).is_none());
        headers.insert("content-type", "text/plain");
        assert!(local_request_error(7420, "PUT", &headers, &allowed).is_some());
    }

    #[test]
    fn websocket_origin_must_match_host() {
        let allowed = vec!["192.168.1.10".to_string(), "localhost".to_string()];
        assert!(ws_origin_allowed(
            Some("http://192.168.1.10:7420"),
            Some("192.168.1.10:7420"),
            7420,
            &allowed
        ));
        assert!(!ws_origin_allowed(
            None,
            Some("192.168.1.10:7420"),
            7420,
            &allowed
        ));
        assert!(!ws_origin_allowed(
            Some("http://evil.com:7420"),
            Some("192.168.1.10:7420"),
            7420,
            &allowed
        ));
    }
}
