//! LAN discovery and terminal pairing banner.

use std::net::IpAddr;

#[derive(Debug, Clone)]
pub struct LanInfo {
    pub primary_ip: String,
    pub all_ips: Vec<String>,
    pub hostname: String,
}

fn priority(ip: &str) -> u8 {
    if ip.starts_with("192.168.") {
        0
    } else if ip.starts_with("10.") {
        1
    } else if ip.starts_with("172.") {
        2
    } else {
        3
    }
}

pub fn get_lan_addresses() -> LanInfo {
    let mut ips: Vec<String> = Vec::new();
    if let Ok(interfaces) = local_ip_address::list_afinet_netifas() {
        for (_, address) in interfaces {
            if let IpAddr::V4(ip) = address {
                let text = ip.to_string();
                if !ips.contains(&text) {
                    ips.push(text);
                }
            }
        }
    }
    ips.sort_by(|a, b| priority(a).cmp(&priority(b)).then_with(|| a.cmp(b)));

    let primary_ip = ips
        .first()
        .cloned()
        .or_else(|| local_ip_address::local_ip().ok().map(|ip| ip.to_string()))
        .unwrap_or_else(|| "127.0.0.1".into());

    LanInfo {
        primary_ip,
        all_ips: ips,
        hostname: hostname().unwrap_or_else(|| "localhost".into()),
    }
}

fn hostname() -> Option<String> {
    std::process::Command::new("hostname")
        .output()
        .ok()
        .map(|output| String::from_utf8_lossy(&output.stdout).trim().to_string())
}

pub fn phone_urls(port: u16, pin: &str, info: &LanInfo) -> (String, String) {
    let base = format!("http://{}:{}", info.primary_ip, port);
    let pairing = format!("{}/?pin={}", base, pin);
    (base, pairing)
}

pub fn phone_allowed_names(extra: &[String], info: &LanInfo) -> Vec<String> {
    let mut names = vec![
        "localhost".to_string(),
        "127.0.0.1".to_string(),
        "[::1]".to_string(),
    ];
    names.extend(info.all_ips.clone());
    names.push(info.hostname.clone());
    names.push(format!("{}.local", info.hostname));
    names.extend(extra.iter().cloned());
    names.sort();
    names.dedup();
    names
}

pub fn print_pairing_banner(port: u16, pin: &str) {
    let info = get_lan_addresses();
    let (base, pairing) = phone_urls(port, pin, &info);
    println!("Deck agent listening on http://localhost:{}", port);
    println!("Management: http://localhost:{}/manage/", port);
    println!("Phone:      {}", base);
    println!("Pairing:    {}", pairing);
    println!("PIN:        {}", pin);

    if let Ok(code) = qrcode::QrCode::new(&pairing) {
        let qr = code
            .render::<qrcode::render::unicode::Dense1x2>()
            .quiet_zone(true)
            .build();
        println!("{}", qr);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn builds_urls_and_allowed_names() {
        let info = LanInfo {
            primary_ip: "192.168.1.10".into(),
            all_ips: vec!["192.168.1.10".into(), "10.0.0.4".into()],
            hostname: "deckpc".into(),
        };
        let (base, pairing) = phone_urls(7420, "123456", &info);
        assert_eq!(base, "http://192.168.1.10:7420");
        assert_eq!(pairing, "http://192.168.1.10:7420/?pin=123456");

        let names = phone_allowed_names(&[], &info);
        assert!(names.iter().any(|name| name == "deckpc.local"));
        assert!(names.iter().any(|name| name == "10.0.0.4"));
    }
}
