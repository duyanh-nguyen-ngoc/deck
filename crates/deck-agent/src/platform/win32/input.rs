//! Native SendInput hotkeys and Unicode typing (no PowerShell, no DLL cache).

use std::mem::size_of;

use super::keys::KeyChord;

const INPUT_KEYBOARD: u32 = 1;
const KEYEVENTF_EXTENDEDKEY: u32 = 0x0001;
const KEYEVENTF_KEYUP: u32 = 0x0002;
const KEYEVENTF_UNICODE: u32 = 0x0004;

#[repr(C)]
#[derive(Clone, Copy)]
struct KeybdInput {
    w_vk: u16,
    w_scan: u16,
    dw_flags: u32,
    time: u32,
    extra: usize,
}

#[repr(C)]
#[derive(Clone, Copy)]
struct Input {
    kind: u32,
    _padding: u32,
    // 40 bytes on x64 — large enough for every INPUT union member.
    data: [u64; 5],
}

#[repr(C)]
struct LastInputInfo {
    cb_size: u32,
    dw_time: u32,
}

unsafe extern "system" {
    fn SendInput(inputs: u32, events: *const Input, size: i32) -> u32;
    fn LockWorkStation() -> i32;
    fn GetLastInputInfo(info: *mut LastInputInfo) -> i32;
    fn GetTickCount() -> u32;
}

fn key_event(vk: u16, scan: u16, flags: u32) -> Input {
    let keyboard = KeybdInput {
        w_vk: vk,
        w_scan: scan,
        dw_flags: flags,
        time: 0,
        extra: 0,
    };
    let mut input = Input {
        kind: INPUT_KEYBOARD,
        _padding: 0,
        data: [0; 5],
    };
    unsafe {
        std::ptr::copy_nonoverlapping(
            &keyboard as *const KeybdInput as *const u8,
            input.data.as_mut_ptr() as *mut u8,
            size_of::<KeybdInput>(),
        );
    }
    input
}

pub fn send_chord(chord: KeyChord) -> Result<(), String> {
    let mut events: Vec<Input> = Vec::with_capacity(4 + chord.modifier_count * 2);
    for &modifier in chord.modifiers.iter().take(chord.modifier_count) {
        let flags = if modifier == 0x5b {
            KEYEVENTF_EXTENDEDKEY
        } else {
            0
        };
        events.push(key_event(modifier, 0, flags));
    }

    let key_flags = if chord.extended {
        KEYEVENTF_EXTENDEDKEY
    } else {
        0
    };
    events.push(key_event(chord.key, 0, key_flags));
    events.push(key_event(chord.key, 0, key_flags | KEYEVENTF_KEYUP));

    for index in (0..chord.modifier_count).rev() {
        let modifier = chord.modifiers[index];
        let flags = if modifier == 0x5b {
            KEYEVENTF_EXTENDEDKEY
        } else {
            0
        };
        events.push(key_event(modifier, 0, flags | KEYEVENTF_KEYUP));
    }

    let sent = unsafe {
        SendInput(
            events.len() as u32,
            events.as_ptr(),
            size_of::<Input>() as i32,
        )
    };
    if sent as usize == events.len() {
        Ok(())
    } else {
        Err("SendInput did not deliver all keystrokes".into())
    }
}

pub fn type_unicode(text: &str) -> Result<(), String> {
    let mut events = Vec::with_capacity(text.encode_utf16().count() * 2);
    for unit in text.encode_utf16() {
        events.push(key_event(0, unit, KEYEVENTF_UNICODE));
        events.push(key_event(0, unit, KEYEVENTF_UNICODE | KEYEVENTF_KEYUP));
    }
    if events.is_empty() {
        return Ok(());
    }
    let sent = unsafe {
        SendInput(
            events.len() as u32,
            events.as_ptr(),
            size_of::<Input>() as i32,
        )
    };
    if sent as usize == events.len() {
        Ok(())
    } else {
        Err("SendInput did not deliver all text".into())
    }
}

pub fn lock() -> Result<(), String> {
    if unsafe { LockWorkStation() } == 0 {
        Err("LockWorkStation failed".into())
    } else {
        Ok(())
    }
}

pub fn idle_seconds() -> f64 {
    let mut info = LastInputInfo {
        cb_size: size_of::<LastInputInfo>() as u32,
        dw_time: 0,
    };
    if unsafe { GetLastInputInfo(&mut info) } == 0 {
        return 0.0;
    }
    let elapsed = unsafe { GetTickCount() }.wrapping_sub(info.dw_time);
    elapsed as f64 / 1000.0
}
