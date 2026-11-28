//! Native CoreAudio master volume via IMMDeviceEnumerator + IAudioEndpointVolume.

use windows::core::GUID;
use windows::Win32::Media::Audio::Endpoints::IAudioEndpointVolume;
use windows::Win32::Media::Audio::{EDataFlow, ERole, IMMDeviceEnumerator};
use windows::Win32::System::Com::{
    CoCreateInstance, CoInitializeEx, CLSCTX_ALL, COINIT_MULTITHREADED,
};

use crate::platform::VolumeState;

const CLSID_MM_DEVICE_ENUMERATOR: GUID = GUID::from_u128(0xbcde0395_e52f_467c_8e3d_c4579291692e);

fn endpoint_volume() -> windows::core::Result<IAudioEndpointVolume> {
    unsafe {
        // RPC_E_CHANGED_MODE simply means COM is already initialized on this thread.
        let _ = CoInitializeEx(None, COINIT_MULTITHREADED);

        let enumerator: IMMDeviceEnumerator =
            CoCreateInstance(&CLSID_MM_DEVICE_ENUMERATOR, None, CLSCTX_ALL)?;
        let device = enumerator.GetDefaultAudioEndpoint(EDataFlow(0), ERole(0))?;
        let volume: IAudioEndpointVolume = device.Activate(CLSCTX_ALL, None)?;
        Ok(volume)
    }
}

pub fn read_volume() -> Option<VolumeState> {
    let volume = endpoint_volume().ok()?;
    unsafe {
        let scalar = volume.GetMasterVolumeLevelScalar().ok()?;
        let muted = volume.GetMute().ok()?.as_bool();
        Some(VolumeState {
            level: (scalar * 100.0).round() as u32,
            muted,
        })
    }
}

pub fn set_volume(level: u32) -> Option<()> {
    let volume = endpoint_volume().ok()?;
    unsafe {
        volume
            .SetMasterVolumeLevelScalar((level.min(100) as f32) / 100.0, std::ptr::null())
            .ok()?;
    }
    Some(())
}

pub fn toggle_mute() -> Option<()> {
    let volume = endpoint_volume().ok()?;
    unsafe {
        let muted = volume.GetMute().ok()?.as_bool();
        volume.SetMute(!muted, std::ptr::null()).ok()?;
    }
    Some(())
}
