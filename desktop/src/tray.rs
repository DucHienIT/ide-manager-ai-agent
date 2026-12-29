//! The icon in the system tray, whose dot has the colour of the overall state, and the menu that it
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

use crate::{dashboard, update, widget};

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
    /// The app's own icon, with a dot in the colour of the state. Without sessions there is no dot.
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

impl Language {
    /// Every text is written in both languages, side by side.
    pub fn say<T>(self, vi: T, en: T) -> T {
        match self {
            Language::Vi => vi,
            Language::En => en,
        }
    }
}

struct Items {
    /// The language of the widget's page.
    language: Mutex<Language>,
    menu: Menu<Wry>,
    dashboard: MenuItem<Wry>,
    widget: CheckMenuItem<Wry>,
    on_top: CheckMenuItem<Wry>,
    autostart: CheckMenuItem<Wry>,
    update: MenuItem<Wry>,
    auto_update: CheckMenuItem<Wry>,
    quit: MenuItem<Wry>,
}

impl Items {
    fn write(&self, stage: &update::Stage) -> tauri::Result<()> {
        let language = *self.language.lock().unwrap();
        let say = |vi, en| language.say::<&str>(vi, en);
        self.dashboard.set_text(say("Mở bảng", "Open the dashboard"))?;
        self.widget.set_text(say("Hiện widget", "Show the widget"))?;
        self.on_top.set_text(say("Luôn nổi trên cùng", "Always on top"))?;
        self.autostart.set_text(say("Chạy cùng Windows", "Start with Windows"))?;
        self.update.set_text(stage.wording(language))?;
        self.update.set_enabled(!matches!(stage, update::Stage::Downloading(_)))?;
        self.auto_update.set_text(say("Tự kiểm tra cập nhật", "Check for updates automatically"))?;
        self.quit.set_text(say("Thoát", "Quit"))
    }
}

/// What the app itself remembers. The page keeps its own choices, and Windows knows about autostart.
#[derive(Clone, Copy, Deserialize, Serialize)]
#[serde(default, rename_all = "camelCase")]
struct Settings {
    on_top: bool,
    auto_update: bool,
}

impl Default for Settings {
    fn default() -> Self {
        Settings { on_top: true, auto_update: true }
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

pub fn auto_update(app: &AppHandle) -> bool {
    app.state::<Mutex<Settings>>().lock().unwrap().auto_update
}

pub fn language(app: &AppHandle) -> Language {
    *app.state::<Items>().language.lock().unwrap()
}

pub fn create(app: &AppHandle) -> tauri::Result<()> {
    let settings = load(app);
    let check = |id: &str, checked: bool| CheckMenuItem::with_id(app, id, "", true, checked, None::<&str>);
    let items = Items {
        language: Mutex::new(Language::Vi),
        menu: Menu::new(app)?,
        dashboard: MenuItem::with_id(app, "dashboard", "", true, None::<&str>)?,
        widget: check("widget", false)?,
        on_top: check("on-top", settings.on_top)?,
        autostart: check("autostart", app.autolaunch().is_enabled().unwrap_or(false))?,
        update: MenuItem::with_id(app, "update", "", true, None::<&str>)?,
        auto_update: check("auto-update", settings.auto_update)?,
        quit: MenuItem::with_id(app, "quit", "", true, None::<&str>)?,
    };
    items.write(&update::Stage::default())?;
    items.menu.append_items(&[
        &items.dashboard,
        &PredefinedMenuItem::separator(app)?,
        &items.widget,
        &items.on_top,
        &items.autostart,
        &PredefinedMenuItem::separator(app)?,
        &items.update,
        &items.auto_update,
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
            "on-top" => {
                let on_top = items.on_top.is_checked().unwrap_or(true);
                widget::set_on_top(app, on_top);
                change(app, |settings| settings.on_top = on_top);
            }
            "autostart" => set_autostart(app, items.autostart.is_checked().unwrap_or(false)),
            "update" => update::check(app),
            "auto-update" => change(app, |settings| settings.auto_update = items.auto_update.is_checked().unwrap_or(true)),
            "quit" => app.exit(0),
            _ => {}
        }
    });
    Ok(())
}

fn change(app: &AppHandle, set: impl FnOnce(&mut Settings)) {
    let state = app.state::<Mutex<Settings>>();
    let mut settings = state.lock().unwrap();
    set(&mut settings);
    if let Err(err) = save(app, *settings) {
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
    *app.state::<Items>().language.lock().unwrap() = language;
    refresh(&app);
    Ok(())
}

/// Writes the menu anew, after the language or the state of an update has changed.
pub fn refresh(app: &AppHandle) {
    if let Err(err) = app.state::<Items>().write(&update::stage(app)) {
        eprintln!("menu: {err}");
    }
}

#[tauri::command]
pub fn menu(app: AppHandle, window: WebviewWindow) -> tauri::Result<()> {
    window.popup_menu(&app.state::<Items>().menu)
}
