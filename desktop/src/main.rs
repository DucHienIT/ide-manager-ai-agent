//! The desktop app: the dashboard in a window of its own, a small widget that stays on top of other
//! windows, and an icon in the system tray. Everything they show comes from the server in ../src,
//! which this program starts and which ends with it.

#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod dashboard;
mod server;
mod session;
mod tray;
mod update;
mod widget;

use std::sync::Mutex;

use tauri::{AppHandle, Manager, RunEvent};
use tauri_plugin_dialog::{DialogExt, MessageDialogKind};
use tauri_plugin_window_state::StateFlags;
use url::Url;

/// Where the dashboard is; `None` until the server has said so.
#[derive(Default)]
struct Origin(Mutex<Option<Url>>);

fn origin(app: &AppHandle) -> Option<Url> {
    app.state::<Origin>().0.lock().unwrap().clone()
}

fn main() {
    tauri::Builder::default()
        // Has to come first: a second copy of the app ends here and hands over what it was opened with.
        .plugin(tauri_plugin_single_instance::init(|app, args, _| session::follow_link(app, args)))
        .plugin(tauri_plugin_autostart::Builder::new().build())
        .plugin(tauri_plugin_deep_link::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(
            tauri_plugin_window_state::Builder::new()
                .with_state_flags(StateFlags::POSITION | StateFlags::SIZE | StateFlags::MAXIMIZED)
                .build(),
        )
        .manage(Origin::default())
        .manage(session::Known::default())
        .manage(update::Updates::default())
        .manage(widget::Fitted::default())
        .invoke_handler(tauri::generate_handler![
            dashboard::open_dashboard,
            dashboard::shrink,
            session::know_sessions,
            session::open_session,
            tray::menu,
            tray::report,
            widget::fit,
            widget::hide,
        ])
        .setup(|app| {
            // The installer registers the links; without it, this copy does so itself.
            #[cfg(debug_assertions)]
            tauri_plugin_deep_link::DeepLinkExt::deep_link(app).register_all()?;
            tray::create(app.handle())?;
            let app = app.handle().clone();
            // A copy run from its source would make way for a release.
            if !cfg!(debug_assertions) {
                update::watch(&app);
            }
            server::keep_running(move |event| on_server(&app, event));
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("the app could not start")
        .run(|_, event| {
            // With the last window closed, the tray icon is still there. Quitting has a code.
            if let RunEvent::ExitRequested { code: None, api, .. } = event {
                api.prevent_exit();
            }
        });
}

/// Called on the server's thread, where windows may be made; an event handler would hang on that.
fn on_server(app: &AppHandle, event: server::Event) {
    match event {
        // After a restart of the server the pages connect to it again by themselves.
        server::Event::Ready(_) if origin(app).is_some() => {}
        server::Event::Ready(url) => {
            *app.state::<Origin>().0.lock().unwrap() = Some(url.clone());
            if let Err(err) = widget::create(app, &url) {
                fail(app, &err.to_string());
            }
            dashboard::open(app, dashboard::session_in(std::env::args()));
        }
        server::Event::Failed(reason) => fail(app, &reason),
    }
}

fn fail(app: &AppHandle, reason: &str) {
    app.dialog().message(reason).title("IDE Manager").kind(MessageDialogKind::Error).blocking_show();
    app.exit(1);
}
