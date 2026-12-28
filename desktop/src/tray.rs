//! The icon in the system tray, which has the colour of the overall state, and the menu that it
//! shares with the widget.

use std::fs;
use std::path::PathBuf;
use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use tauri::image::Image;
use tauri::include_image;
use tauri::menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Manager, WebviewWindow, Wry};
use tauri_plugin_autostart::ManagerExt;

use crate::{dashboard, widget};

const ID: &str = "main";

/// As `overview` in public/common.js puts it.
#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum State {
    Waiting,
    Busy,
    Idle,
    None,
}

impl State {
    /// The same pictures as `FAVICON` in public/common.js.
    fn icon(self) -> Image<'static> {
        match self {
            State::Waiting => include_image!("icons/tray-waiting.png"),
            State::Busy => include_image!("icons/tray-busy.png"),
            State::Idle => include_image!("icons/tray-idle.png"),
            State::None => include_image!("icons/tray-none.png"),
        }
    }
}

#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Language {
    Vi,
    En,
}

struct Items {
    menu: Menu<Wry>,
    dashboard: MenuItem<Wry>,
    widget: CheckMenuItem<Wry>,
    on_top: CheckMenuItem<Wry>,
    autostart: CheckMenuItem<Wry>,
    quit: MenuItem<Wry>,
}

impl Items {
    fn write(&self, language: Language) -> tauri::Result<()> {
        let say = |vi: &'static str, en: &'static str| match language {
            Language::Vi => vi,
            Language::En => en,
        };
        self.dashboard.set_text(say("Mở bảng", "Open the dashboard"))?;
        self.widget.set_text(say("Hiện widget", "Show the widget"))?;
        self.on_top.set_text(say("Luôn nổi trên cùng", "Always on top"))?;
        self.autostart.set_text(say("Chạy cùng Windows", "Start with Windows"))?;
        self.quit.set_text(say("Thoát", "Quit"))
    }
}

/// What the app itself remembers. The page keeps its own choices, and Windows knows about autostart.
#[derive(Clone, Copy, Deserialize, Serialize)]
#[serde(default, rename_all = "camelCase")]
struct Settings {
    on_top: bool,
}

impl Default for Settings {
    fn default() -> Self {
        Settings { on_top: true }
    }
}

fn settings_file(app: &AppHandle) -> tauri::Result<PathBuf> {
    Ok(app.path().app_config_dir()?.join("settings.json"))
}

fn load(app: &AppHandle) -> Settings {
    settings_file(app).ok().and_then(|file| fs::read(file).ok()).and_then(|json| serde_json::from_slice(&json).ok()).unwrap_or_default()
}

fn save(app: &AppHandle, settings: Settings) -> Result<(), Box<dyn std::error::Error>> {
    let file = settings_file(app)?;
    fs::create_dir_all(file.parent().expect("a file in a folder"))?;
    Ok(fs::write(file, serde_json::to_vec_pretty(&settings)?)?)
}

pub fn on_top(app: &AppHandle) -> bool {
    app.state::<Mutex<Settings>>().lock().unwrap().on_top
}

pub fn create(app: &AppHandle) -> tauri::Result<()> {
    let settings = load(app);
    let check = |id: &str, checked: bool| CheckMenuItem::with_id(app, id, "", true, checked, None::<&str>);
    let items = Items {
        menu: Menu::new(app)?,
        dashboard: MenuItem::with_id(app, "dashboard", "", true, None::<&str>)?,
        widget: check("widget", false)?,
        on_top: check("on-top", settings.on_top)?,
        autostart: check("autostart", app.autolaunch().is_enabled().unwrap_or(false))?,
        quit: MenuItem::with_id(app, "quit", "", true, None::<&str>)?,
    };
    items.write(Language::Vi)?;
    items.menu.append_items(&[
        &items.dashboard,
        &PredefinedMenuItem::separator(app)?,
        &items.widget,
        &items.on_top,
        &items.autostart,
        &PredefinedMenuItem::separator(app)?,
        &items.quit,
    ])?;
    TrayIconBuilder::with_id(ID)
        .icon(State::None.icon())
        .tooltip("IDE Manager")
        .menu(&items.menu)
        .show_menu_on_left_click(false)
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = event {
                let app = tray.app_handle();
                let shown = app.state::<Items>().widget.is_checked().unwrap_or(true);
                widget::set_shown(app, !shown);
            }
        })
        .build(app)?;
    app.manage(Mutex::new(settings));
    app.manage(items);
    // The menu is also the widget's, so its clicks are not tied to the tray icon.
    app.on_menu_event(|app, event| {
        let items = app.state::<Items>();
        // Windows has already moved the tick of the line that was clicked.
        match event.id().as_ref() {
            "dashboard" => dashboard::open(app, None),
            "widget" => widget::set_shown(app, items.widget.is_checked().unwrap_or(true)),
            "on-top" => set_on_top(app, items.on_top.is_checked().unwrap_or(true)),
            "autostart" => set_autostart(app, items.autostart.is_checked().unwrap_or(false)),
            "quit" => app.exit(0),
            _ => {}
        }
    });
    Ok(())
}

fn set_on_top(app: &AppHandle, on_top: bool) {
    widget::set_on_top(app, on_top);
    let settings = Settings { on_top };
    *app.state::<Mutex<Settings>>().lock().unwrap() = settings;
    if let Err(err) = save(app, settings) {
        eprintln!("settings: {err}");
    }
}

fn set_autostart(app: &AppHandle, wanted: bool) {
    let startup = app.autolaunch();
    let _ = if wanted { startup.enable() } else { startup.disable() };
    // The tick tells what Windows will do, also when it refused.
    let _ = app.state::<Items>().autostart.set_checked(startup.is_enabled().unwrap_or(false));
}

pub fn widget_shown(app: &AppHandle, shown: bool) {
    let _ = app.state::<Items>().widget.set_checked(shown);
}

/// The widget's page tells how things stand, and in which language to say so.
#[tauri::command]
pub fn report(app: AppHandle, state: State, headline: String, language: Language) -> tauri::Result<()> {
    if let Some(tray) = app.tray_by_id(ID) {
        tray.set_icon(Some(state.icon()))?;
        tray.set_tooltip(Some(format!("IDE Manager: {headline}")))?;
    }
    app.state::<Items>().write(language)
}

#[tauri::command]
pub fn menu(app: AppHandle, window: WebviewWindow) -> tauri::Result<()> {
    window.popup_menu(&app.state::<Items>().menu)
}
