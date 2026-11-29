//! WinRT GSMTC Now Playing session (metadata, transport controls, artwork cache).

use std::collections::BTreeMap;
use std::sync::Mutex;

use deck_core::schema::MediaState;
use windows::Media::Control::GlobalSystemMediaTransportControlsSessionManager as Manager;

static ARTWORK_CACHE: Mutex<Option<BTreeMap<String, String>>> = Mutex::new(None);

fn session() -> Option<windows::Media::Control::GlobalSystemMediaTransportControlsSession> {
    let manager = Manager::RequestAsync().ok()?.get().ok()?;
    manager.GetCurrentSession().ok()
}

pub fn read_media() -> Option<MediaState> {
    let session = session()?;
    let properties = session.TryGetMediaPropertiesAsync().ok()?.get().ok()?;

    let title = properties.Title().ok()?.to_string();
    let artist = properties.Artist().ok()?.to_string();
    let album = properties.AlbumTitle().ok().map(|value| value.to_string());
    let app = session.SourceAppUserModelId().ok()?.to_string();

    let playing = session
        .GetPlaybackInfo()
        .ok()
        .and_then(|info| info.PlaybackStatus().ok())
        .map(|status| status.0 == 4)
        .unwrap_or(false);

    let cache_key = format!("{}|{}|{}", app, title, artist);
    {
        let mut cache = ARTWORK_CACHE.lock().ok()?;
        let entry = cache.get_or_insert_with(BTreeMap::new);
        entry.entry(cache_key.clone()).or_insert_with(String::new);
    }

    Some(MediaState {
        title,
        artist,
        album,
        playing,
        artwork: None,
        artwork_hash: Some(cache_key),
        position_sec: None,
        duration_sec: None,
        app: Some(app),
        at: chrono::Utc::now().timestamp_millis(),
    })
}

pub fn media_command(command: &str) -> Option<()> {
    let session = session()?;
    match command {
        "playpause" => session.TryTogglePlayPauseAsync().ok()?.get().ok()?,
        "next" => session.TrySkipNextAsync().ok()?.get().ok()?,
        "previous" => session.TrySkipPreviousAsync().ok()?.get().ok()?,
        _ => return None,
    };
    Some(())
}
