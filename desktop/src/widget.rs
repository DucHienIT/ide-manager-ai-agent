//! The widget: a small window without a frame that shows ../../public/widget.html.

use tauri::{
    AppHandle, LogicalPosition, LogicalSize, Manager, PhysicalPosition, PhysicalSize, WebviewUrl, WebviewWindow, WebviewWindowBuilder,
    WindowEvent,
};
use tauri_plugin_window_state::{AppHandleExt, StateFlags};
use url::Url;

use crate::{dashboard, tray};

const LABEL: &str = "widget";
const WIDTH: f64 = 340.0;

/// Makes the widget, out of sight until it is asked for. Its page is needed from the start: the tray
/// icon gets its colour from there.
pub fn create(app: &AppHandle, home: &Url) -> tauri::Result<()> {
    let page = home.join("widget").expect("a plain path");
    let home = home.clone();
    let mut builder = WebviewWindowBuilder::new(app, LABEL, WebviewUrl::External(page))
        .title("IDE Manager")
        .inner_size(WIDTH, 200.0)
        .decorations(false)
        .resizable(false)
        .maximizable(false)
        .minimizable(false)
        .skip_taskbar(true)
        .always_on_top(tray::on_top(app))
        .focused(false)
        .visible(false)
        .on_navigation(move |url| dashboard::stays(&home, url));
    // On the right, but clear of the buttons of a maximised window. The next time it is where it was left.
    if let Some(monitor) = app.primary_monitor()? {
        let area = monitor.work_area();
        let corner: LogicalPosition<f64> = area.position.to_logical(monitor.scale_factor());
        let size: LogicalSize<f64> = area.size.to_logical(monitor.scale_factor());
        builder = builder.position(corner.x + size.width - WIDTH - 24.0, corner.y + 96.0);
    }
    let window = builder.build()?;
    let app = app.clone();
    window.on_window_event(move |event| match event {
        // Alt+F4 puts it away; the tray icon brings it back.
        WindowEvent::CloseRequested { api, .. } => {
            api.prevent_close();
            set_shown(&app, false);
        }
        // Most likely it has just been moved. Windows may end the app without a chance to save.
        WindowEvent::Focused(false) => save_places(&app),
        _ => {}
    });
    Ok(())
}

/// Where the windows are, for the next start. Quitting does this by itself.
pub fn save_places(app: &AppHandle) {
    let _ = app.save_window_state(StateFlags::POSITION | StateFlags::SIZE | StateFlags::MAXIMIZED);
}

pub fn set_shown(app: &AppHandle, shown: bool) {
    let Some(window) = app.get_webview_window(LABEL) else { return };
    let _ = if shown { window.show() } else { window.hide() };
    tray::widget_shown(app, shown);
}

pub fn set_on_top(app: &AppHandle, on_top: bool) {
    if let Some(window) = app.get_webview_window(LABEL) {
        let _ = window.set_always_on_top(on_top);
    }
}

#[tauri::command]
pub fn hide(app: AppHandle) {
    set_shown(&app, false);
}

/// Makes the window as tall as its page.
#[tauri::command]
pub fn fit(window: WebviewWindow, height: f64) -> tauri::Result<()> {
    let before = window.inner_size()?;
    let after: PhysicalSize<u32> = LogicalSize::new(WIDTH, height.clamp(20.0, 1000.0)).to_physical(window.scale_factor()?);
    if after != before {
        let at = window.outer_position()?;
        window.set_size(after)?;
        // In the lower half of the screen the bottom edge stays put, so that it does not grow out of sight.
        if let Some(monitor) = window.current_monitor()? {
            let middle = monitor.position().y + monitor.size().height as i32 / 2;
            if at.y + before.height as i32 / 2 > middle {
                window.set_position(PhysicalPosition::new(at.x, at.y + before.height as i32 - after.height as i32))?;
            }
        }
    }
    Ok(())
}
