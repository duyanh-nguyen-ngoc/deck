//! Host allowlist and permission assertions.

use super::manifest::PluginPermissions;

pub struct PermissionError(pub String);

pub fn host_allowed(url: &str, granted: &[String]) -> bool {
    if granted.is_empty() {
        return false;
    }

    let (scheme, rest) = match url.split_once("://") {
        Some(value) => value,
        None => return false,
    };
    if !matches!(scheme, "http" | "https" | "ws" | "wss") {
        return false;
    }
    let authority = rest.split('/').next().unwrap_or("");
    if authority.is_empty() || authority.contains('@') {
        return false;
    }
    let host = authority
        .rsplit_once(':')
        .map(|(host, _)| host)
        .unwrap_or(authority);
    let host = host
        .trim_start_matches('[')
        .trim_end_matches(']')
        .to_ascii_lowercase();

    for entry in granted {
        let entry = entry.trim().to_ascii_lowercase();
        if entry.starts_with("ws://") || entry.starts_with("wss://") {
            let expected_scheme = if entry.starts_with("wss://") {
                "wss"
            } else {
                "ws"
            };
            let expected_authority = entry
                .split_once("://")
                .map(|(_, value)| value)
                .unwrap_or("");
            if scheme == expected_scheme && authority.eq_ignore_ascii_case(expected_authority) {
                return true;
            }
            continue;
        }
        if let Some(suffix) = entry.strip_prefix("*.") {
            if host.ends_with(&format!(".{}", suffix)) {
                return true;
            }
        } else if host == entry {
            return true;
        }
    }
    false
}

impl std::fmt::Display for PermissionError {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(formatter, "{}", self.0)
    }
}

pub fn assert_permission(
    granted: Option<&PluginPermissions>,
    key: &str,
) -> Result<(), PermissionError> {
    let allowed = match (granted, key) {
        (Some(permissions), "shell") => permissions.shell == Some(true),
        (Some(permissions), "keyboard") => permissions.keyboard == Some(true),
        (Some(permissions), "storage") => permissions.storage == Some(true),
        (Some(permissions), "notify") => permissions.notify == Some(true),
        _ => false,
    };

    if allowed {
        Ok(())
    } else {
        Err(PermissionError(format!("Missing {} permission", key)))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn matches_exact_wildcard_and_ws_origins() {
        let granted = vec![
            "api.example.com".into(),
            "*.example.org".into(),
            "wss://stream.example.com:443".into(),
        ];
        assert!(host_allowed("https://api.example.com/value", &granted));
        assert!(host_allowed("https://sub.example.org/x", &granted));
        assert!(host_allowed("wss://stream.example.com:443", &granted));
        assert!(!host_allowed("https://example.com.evil.test", &granted));
        assert!(!host_allowed("file:///etc/passwd", &granted));
        assert!(!host_allowed("https://api.example.com", &[]));
    }

    #[test]
    fn asserts_permissions() {
        let granted = PluginPermissions {
            network: vec![],
            shell: Some(true),
            ..PluginPermissions::default()
        };
        assert!(assert_permission(Some(&granted), "shell").is_ok());
        assert!(assert_permission(Some(&granted), "storage").is_err());
        assert!(assert_permission(None, "shell").is_err());
    }
}
