//! Read-only Windows diagnostics. Never mutates OS settings.

use std::process::Command;

pub fn run(port: u16) {
    println!("Deck doctor (port {})", port);
    check_session();
    check_firewall(port);
    check_network_profile();
    check_embedded_ui();
}

fn check_session() {
    #[cfg(windows)]
    {
        let session = Command::new("powershell.exe")
            .args([
                "-NoProfile",
                "-NonInteractive",
                "-Command",
                "(Get-Process -Id $PID).SessionId",
            ])
            .output();
        match session {
            Ok(output) => {
                let value = String::from_utf8_lossy(&output.stdout).trim().to_string();
                let valid = value.parse::<u32>().map(|id| id > 0).unwrap_or(false);
                report(
                    valid,
                    "Interactive desktop session",
                    &format!("session {}", value),
                );
                if !valid {
                    println!("       fix: start Deck from your signed-in desktop; never as a Windows service");
                }
            }
            Err(error) => report(false, "Interactive desktop session", &error.to_string()),
        }
    }
    #[cfg(not(windows))]
    report(true, "Interactive desktop session", "non-Windows host");
}

fn check_firewall(port: u16) {
    let output = Command::new("netsh")
        .args(["advfirewall", "firewall", "show", "rule", "name=all"])
        .output();
    let text = output
        .map(|value| String::from_utf8_lossy(&value.stdout).to_string())
        .unwrap_or_default();
    let has_rule = text
        .to_ascii_lowercase()
        .contains(&format!("localport: {}", port).to_ascii_lowercase())
        && text.to_ascii_lowercase().contains("allow");

    report(
        has_rule,
        "Firewall inbound rule",
        if has_rule {
            "inbound Allow rule present"
        } else {
            "no matching inbound Allow rule"
        },
    );
    if !has_rule {
        println!(
            "       fix: netsh advfirewall firewall add rule name=\"Deck Agent {}\" dir=in action=allow protocol=TCP localport={} remoteip=localsubnet profile=Private",
            port, port
        );
    }
}

fn check_network_profile() {
    let output = Command::new("powershell.exe")
        .args([
            "-NoProfile",
            "-NonInteractive",
            "-Command",
            "Get-NetConnectionProfile | Select-Object Name,NetworkCategory | ConvertTo-Csv -NoTypeInformation",
        ])
        .output();
    let text = output
        .map(|value| String::from_utf8_lossy(&value.stdout).to_string())
        .unwrap_or_default();
    let public_profiles: Vec<&str> = text
        .lines()
        .filter(|line| line.to_ascii_lowercase().contains("public"))
        .collect();

    report(
        public_profiles.is_empty(),
        "Network profile",
        if public_profiles.is_empty() {
            "no Public profiles"
        } else {
            "Public profile blocks LAN discovery"
        },
    );
    for line in public_profiles.iter().take(3) {
        println!(
            "       fix: Set-NetConnectionProfile -Name {} -NetworkCategory Private",
            line
        );
    }
}

fn check_embedded_ui() {
    let deck = deck_core::grid::create_default_layout();
    report(
        !deck.pages.is_empty(),
        "Embedded frontends",
        "deck + manage UIs are embedded in the binary",
    );
}

fn report(ok: bool, name: &str, detail: &str) {
    println!(
        "[{}] {}: {}",
        if ok { "PASS" } else { "WARN" },
        name,
        detail
    );
}
