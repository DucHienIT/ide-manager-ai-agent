//! The full dashboard, in a window of its own, and the links that open it.

use tauri::webview::NewWindowResponse;
use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindowBuilder};
use url::{Url, form_urlencoded};

use crate::{origin, widget};

const LABEL: &str = "dashboard";

/// The session that a link among a program's arguments names. A notification opens such a link,
/// `ide-manager://open?s=<session key>`, but so can any web page, so nothing in it is trusted: all it
/// can do is name a session.
pub fn session_in(args: impl IntoIterator<Item = String>) -> Option<String> {
    let url = args.into_iter().filter_map(|arg| Url::parse(&arg).ok()).find(|url| url.scheme() == "ide-manager")?;
    url.query_pairs().find(|(name, _)| name == "s").map(|(_, key)| key.into_owned())
}

#[tauri::command]
pub fn open_dashboard(app: AppHandle, session: Option<String>) {
    open(&app, session);
}

/// Puts the widget in the dashboard's place.
#[tauri::command]
pub fn shrink(app: AppHandle) {
    // In this order the keyboard stays with the app: see also `show`.
    widget::set_shown(&app, true);
    if let Some(window) = app.get_webview_window(LABEL) {
        // Not closed, so that it comes back at once and as it was.
        let _ = window.hide();
    }
}

/// Shows the dashboard in the widget's place, with the details of one session unfolded if its key is
/// given.
pub fn open(app: &AppHandle, session: Option<String>) {
    let app = app.clone();
    // On a thread of its own: making a window from a command or an event handler hangs on Windows.
    std::thread::spawn(move || {
        if let Err(err) = show(&app, session.as_deref()) {
            eprintln!("dashboard: {err}");
        }
    });
}

fn show(app: &AppHandle, session: Option<&str>) -> tauri::Result<()> {
    let Some(home) = origin(app) else { return Ok(()) };
    let url = address(&home, session);
    let Some(window) = app.get_webview_window(LABEL) else {
        let for_links = home.clone();
        WebviewWindowBuilder::new(app, LABEL, WebviewUrl::External(url))
            .title("IDE Manager")
            .inner_size(1280.0, 860.0)
            .min_inner_size(380.0, 480.0)
            .prevent_overflow()
            .zoom_hotkeys_enabled(true)
            .on_document_title_changed(|window, title| {
                let _ = window.set_title(&title);
            })
            .on_navigation(move |url| stays(&home, url))
            // The decor screen can move to a window of its own.
            .on_new_window(move |url, _| if stays(&for_links, &url) { NewWindowResponse::Allow } else { NewWindowResponse::Deny })
            .build()?;
        widget::set_shown(app, false);
        return Ok(());
    };
    if session.is_some() {
        window.navigate(url)?;
    }
    window.unminimize()?;
    window.show()?;
    window.set_focus()?;
    // Only now: Windows gives the focus to another program once the window that has it is gone.
    widget::set_shown(app, false);
    Ok(())
}

/// The dashboard's address. Its page reads the session from the fragment: see `keyFromHash` in app.js.
fn address(home: &Url, session: Option<&str>) -> Url {
    let mut url = home.clone();
    if let Some(key) = session {
        url.set_fragment(Some(&form_urlencoded::Serializer::new(String::new()).append_pair("s", key).finish()));
    }
    url
}

/// Whether a page belongs in the app's windows. Any other opens in the browser instead, such as the
/// addresses for other devices.
pub fn stays(home: &Url, url: &Url) -> bool {
    if url.origin() == home.origin() {
        return true;
    }
    if matches!(url.scheme(), "http" | "https") {
        let _ = tauri_plugin_opener::open_url(url.as_str(), None::<&str>);
    }
    false
}

#[cfg(test)]
mod tests {
    use super::*;

    fn args(link: &str) -> Vec<String> {
        vec![r"C:\Apps\ide-manager.exe".into(), link.into()]
    }

    #[test]
    fn a_link_names_a_session_and_nothing_else() {
        assert_eq!(session_in(args("--port")), None);
        assert_eq!(session_in(args("https://example.com/?s=a")), None);
        assert_eq!(session_in(args("ide-manager://open")), None);
        assert_eq!(session_in(args("ide-manager://open?s=claude%3Aa%26b")).as_deref(), Some("claude:a&b"));
    }

    #[test]
    fn a_session_key_cannot_change_where_the_window_goes() {
        let home = Url::parse("http://127.0.0.1:4680").unwrap();
        assert_eq!(address(&home, None).as_str(), "http://127.0.0.1:4680/");
        let url = address(&home, Some("x&y=#/../ z"));
        assert_eq!(url.as_str(), "http://127.0.0.1:4680/#s=x%26y%3D%23%2F..%2F+z");
    }
}
