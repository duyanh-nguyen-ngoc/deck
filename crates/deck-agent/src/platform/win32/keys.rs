//! Hotkey string parser producing Win32 virtual keys.

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct KeyChord {
    pub modifiers: [u16; 4],
    pub modifier_count: usize,
    pub key: u16,
    pub extended: bool,
}

fn modifier(token: &str) -> Option<u16> {
    match token {
        "ctrl" | "control" | "cmd" | "command" => Some(0x11),
        "shift" => Some(0x10),
        "alt" | "option" => Some(0x12),
        "win" | "super" | "meta" => Some(0x5b),
        _ => None,
    }
}

fn is_extended(key: u16) -> bool {
    matches!(key, 0x21..=0x2e | 0x5b | 0x5c)
}

fn named_key(token: &str) -> Option<u16> {
    let value = match token {
        "backspace" => 0x08,
        "tab" => 0x09,
        "enter" | "return" => 0x0d,
        "esc" | "escape" => 0x1b,
        "space" | "spacebar" => 0x20,
        "pageup" => 0x21,
        "pagedown" => 0x22,
        "end" => 0x23,
        "home" => 0x24,
        "left" => 0x25,
        "up" => 0x26,
        "right" => 0x27,
        "down" => 0x28,
        "insert" => 0x2d,
        "delete" | "del" => 0x2e,
        "print" | "printscreen" => 0x2c,
        "win" | "super" | "meta" => 0x5b,
        _ => {
            if token.len() == 1 {
                let ch = token.chars().next()?;
                if ch.is_ascii_alphabetic() {
                    return Some(ch.to_ascii_uppercase() as u16);
                }
                if ch.is_ascii_digit() {
                    return Some(ch as u16);
                }
            }
            if let Some(number) = token.strip_prefix('f') {
                if let Ok(value) = number.parse::<u32>() {
                    if (1..=24).contains(&value) {
                        return Some(0x70 + value as u16 - 1);
                    }
                }
            }
            return None;
        }
    };
    Some(value)
}

pub fn parse_hotkey(spec: &str) -> Result<KeyChord, String> {
    if spec.trim().is_empty() {
        return Err("hotkey specification must not be empty".into());
    }

    let mut modifiers = [0u16; 4];
    let mut modifier_count = 0usize;
    let mut main_keys = Vec::new();

    for raw in spec.split('+') {
        let token = raw.trim().to_ascii_lowercase();
        if token.is_empty() {
            return Err(format!("unknown key in hotkey: {}", spec));
        }
        if let Some(code) = modifier(&token) {
            if !modifiers[..modifier_count].contains(&code) && modifier_count < 4 {
                modifiers[modifier_count] = code;
                modifier_count += 1;
            }
        } else if let Some(code) = named_key(&token) {
            main_keys.push(code);
        } else {
            return Err(format!("unknown key in hotkey: {}", token));
        }
    }

    if main_keys.len() != 1 {
        return Err(format!(
            "hotkey must contain exactly one main key: {}",
            spec
        ));
    }

    let key = main_keys[0];
    Ok(KeyChord {
        modifiers,
        modifier_count,
        key,
        extended: is_extended(key),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_common_chords() {
        let chord = parse_hotkey("ctrl+shift+s").unwrap();
        assert_eq!(chord.modifiers[..chord.modifier_count], [0x11, 0x10]);
        assert_eq!(chord.key, b'S' as u16);
        assert_eq!(parse_hotkey("cmd+c").unwrap().modifiers[0], 0x11);
        assert!(parse_hotkey("up").unwrap().extended);
        assert_eq!(parse_hotkey("f13").unwrap().key, 0x7c);
    }

    #[test]
    fn rejects_bad_specs() {
        assert!(parse_hotkey("").is_err());
        assert!(parse_hotkey("ctrl+banana").is_err());
        assert!(parse_hotkey("ctrl+").is_err());
    }
}
