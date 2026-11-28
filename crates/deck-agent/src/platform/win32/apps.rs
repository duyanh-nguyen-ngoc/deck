//! Start Menu shortcut discovery via IShellLinkW + IPersistFile.

use std::fs;
use std::path::{Path, PathBuf};

use deck_core::schema::AppInfo;
use sha2::{Digest, Sha256};
use windows::core::{Interface, GUID, HSTRING};
use windows::Win32::System::Com::{
    CoCreateInstance, CoInitializeEx, IPersistFile, CLSCTX_ALL, COINIT_MULTITHREADED, STGM_READ,
};
use windows::Win32::UI::Shell::IShellLinkW;

const CLSID_SHELL_LINK: GUID = GUID::from_u128(0x00021401_0000_0000_c000_000000000046);

fn shortcut_target(path: &Path) -> Option<String> {
    unsafe {
        let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
        let link: IShellLinkW = CoCreateInstance(&CLSID_SHELL_LINK, None, CLSCTX_ALL).ok()?;
        let persist: IPersistFile = link.cast().ok()?;
        let wide = path.to_string_lossy();
        persist
            .Load(&HSTRING::from(wide.as_ref()), STGM_READ)
            .ok()?;

        let mut buffer = [0u16; 1024];
        link.GetPath(&mut buffer, std::ptr::null_mut(), 0).ok()?;
        let end = buffer
            .iter()
            .position(|value| *value == 0)
            .unwrap_or(buffer.len());
        let target = String::from_utf16_lossy(&buffer[..end]);
        if target.is_empty() {
            None
        } else {
            Some(target)
        }
    }
}

fn excluded(name: &str) -> bool {
    let lower = name.to_ascii_lowercase();
    lower.contains("uninstall")
        || lower.contains("help")
        || lower.contains("readme")
        || lower.contains("documentation")
}

fn collect(root: &Path, found: &mut Vec<AppInfo>, seen: &mut Vec<String>) {
    let entries = match fs::read_dir(root) {
        Ok(entries) => entries,
        Err(_) => return,
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_dir() {
            collect(&path, found, seen);
            continue;
        }
        if path.extension().and_then(|ext| ext.to_str()) != Some("lnk") {
            continue;
        }
        let name = path
            .file_stem()
            .and_then(|value| value.to_str())
            .unwrap_or("")
            .to_string();
        if excluded(&name) {
            continue;
        }
        let target = match shortcut_target(&path) {
            Some(target) => target,
            None => continue,
        };
        let mut hasher = Sha256::new();
        hasher.update(path.to_string_lossy().as_bytes());
        let id = hex::encode(hasher.finalize());
        let id = id[..16].to_string();
        if seen.contains(&id) {
            continue;
        }
        seen.push(id.clone());
        found.push(AppInfo { id, name, target });
    }
}

pub fn list_apps() -> Vec<AppInfo> {
    let mut apps = Vec::new();
    let mut seen = Vec::new();
    let roots = [
        std::env::var("APPDATA")
            .map(|value| PathBuf::from(value).join(r"Microsoft\Windows\Start Menu\Programs"))
            .ok(),
        std::env::var("ProgramData")
            .map(|value| PathBuf::from(value).join(r"Microsoft\Windows\Start Menu\Programs"))
            .ok(),
    ];

    for root in roots.into_iter().flatten() {
        collect(&root, &mut apps, &mut seen);
    }
    apps.sort_by(|a, b| a.name.cmp(&b.name));
    apps
}
