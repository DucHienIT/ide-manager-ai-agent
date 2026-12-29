//! The widget: a small window without a frame that shows ../../public/widget.html.

use std::sync::Mutex;

use tauri::{
    AppHandle, LogicalPosition, LogicalSize, Manager, PhysicalPosition, PhysicalSize, State, WebviewUrl, WebviewWindow,
    WebviewWindowBuilder, WindowEvent,
};
use tauri_plugin_window_state::{AppHandleExt, StateFlags};
use url::Url;

use crate::{dashboard, tray};

const LABEL: &str = "widget";
/// Until the page asks for another.
const WIDTH: f64 = 340.0;

type Rect = (PhysicalPosition<i32>, PhysicalSize<u32>);

/// Where `fit` last put the window, and where it stood before `fit` first touched it. As long as
/// nobody moves it, every new size is worked out from there, so that a widget that had to make room
/// for its settings goes back to its old place afterwards.
#[derive(Default)]
pub struct Fitted(Mutex<Option<(Rect, Rect)>>);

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

/// Gives the window the size of its page. `width` is missing in pages of versions up to 0.6.0.
#[tauri::command]
pub fn fit(window: WebviewWindow, fitted: State<Fitted>, height: f64, width: Option<f64>) -> tauri::Result<()> {
    let wanted = LogicalSize::new(width.unwrap_or(WIDTH).clamp(200.0, 1000.0), height.clamp(20.0, 1000.0));
    let size: PhysicalSize<u32> = wanted.to_physical(window.scale_factor()?);
    let now = (window.outer_position()?, window.inner_size()?);
    if size == now.1 {
        return Ok(());
    }
    let mut fitted = fitted.0.lock().unwrap();
    let home = fitted.filter(|(put, _)| *put == now).map_or(now, |(_, home)| home);
    window.set_size(size)?;
    if let Some(monitor) = window.current_monitor()? {
        // Without the taskbar.
        let area = monitor.work_area();
        let x = along(home.0.x, home.1.width, size.width, area.position.x, area.size.width);
        let y = along(home.0.y, home.1.height, size.height, area.position.y, area.size.height);
        window.set_position(PhysicalPosition::new(x, y))?;
    }
    *fitted = Some(((window.outer_position()?, window.inner_size()?), home));
    Ok(())
}

/// Where a window starts after its length has changed, along one side of a screen. In the farther
/// half of the screen its far edge stays put, so that it does not grow out of sight. It also moves
/// where it would otherwise reach over the end, but never further in than it was before.
fn along(at: i32, before: u32, after: u32, start: i32, length: u32) -> i32 {
    let [before, after, length] = [before, after, length].map(|value| value as i32);
    let is_far = at + before / 2 > start + length / 2;
    let wanted = if is_far { at + before - after } else { at };
    let end = (start + length).max(at + before);
    wanted.min(end - after).max(start.min(at))
}

#[cfg(test)]
mod tests {
    use super::along;

    #[test]
    fn a_window_grows_towards_the_middle_of_the_screen() {
        assert_eq!(along(100, 300, 400, 0, 1080), 100);
        assert_eq!(along(700, 300, 400, 0, 1080), 600);
        assert_eq!(along(700, 300, 40, 0, 1080), 960);
        // On a screen to the left of the first one.
        assert_eq!(along(-400, 340, 500, -1920, 1920), -560);
    }

    #[test]
    fn a_window_that_grows_stays_on_the_screen() {
        assert_eq!(along(300, 300, 900, 0, 1080), 180);
        assert_eq!(along(500, 300, 900, 0, 1080), 0);
        // Too large for it: the top is what matters.
        assert_eq!(along(100, 300, 1200, 0, 1080), 0);
    }

    #[test]
    fn a_window_someone_put_over_the_edge_is_left_there() {
        assert_eq!(along(900, 300, 320, 0, 1080), 880);
        assert_eq!(along(-50, 340, 400, 0, 1920), -50);
        assert_eq!(along(900, 300, 300, 0, 1080), 900);
    }
}
