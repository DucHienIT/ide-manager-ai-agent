//! Looks for a newer version among the releases on GitHub, and installs it once the user has said
//! yes. Where to look, and the key that a version has to be signed with, are in tauri.conf.json.

use std::sync::Mutex;
use std::thread;
use std::time::Duration;

use tauri::async_runtime::block_on;
use tauri::{AppHandle, Manager};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};
use tauri_plugin_updater::{Result, Update, UpdaterExt};

use crate::tray::{self, Language};
use crate::{server, widget};

/// By then the network is up after signing in, and the widget's page has told the language.
const FIRST: Duration = Duration::from_secs(20);
const EVERY: Duration = Duration::from_secs(6 * 60 * 60);

const CHECK_TIMEOUT: Duration = Duration::from_secs(30);
const DOWNLOAD_TIMEOUT: Duration = Duration::from_secs(15 * 60);

const RELEASES: &str = "https://github.com/DucHienIT/ide-manager-ai-agent/releases/latest";

/// What the line in the menu is about.
#[derive(Clone, Default)]
pub enum Stage {
    #[default]
    Unknown,
    /// This version can be installed.
    Found(String),
    /// This version is on its way.
    Downloading(String),
}

impl Stage {
    pub fn wording(&self, language: Language) -> String {
        match self {
            Stage::Unknown => language.say("Kiểm tra cập nhật", "Check for updates").into(),
            Stage::Found(version) => language.say(format!("Cập nhật lên {version}..."), format!("Update to {version}...")),
            Stage::Downloading(version) => language.say(format!("Đang tải bản {version}..."), format!("Downloading {version}...")),
        }
    }
}

#[derive(Default)]
pub struct Updates(Mutex<Stage>);

pub fn stage(app: &AppHandle) -> Stage {
    app.state::<Updates>().0.lock().unwrap().clone()
}

fn set_stage(app: &AppHandle, stage: Stage) {
    *app.state::<Updates>().0.lock().unwrap() = stage;
    tray::refresh(app);
}

/// Goes to another stage, unless an update is already on its way: more than one question can be open,
/// since one that came by itself may be behind other windows when the user asks for it in the menu.
fn advance(app: &AppHandle, stage: Stage) -> bool {
    {
        let updates = app.state::<Updates>();
        let mut current = updates.0.lock().unwrap();
        if matches!(*current, Stage::Downloading(_)) {
            return false;
        }
        *current = stage;
    }
    tray::refresh(app);
    true
}

/// Looks every few hours, unless that is switched off, and asks about each version once. After a "not
/// now" the menu still has it.
pub fn watch(app: &AppHandle) {
    let app = app.clone();
    thread::spawn(move || {
        let mut asked = None;
        let mut pause = FIRST;
        loop {
            thread::sleep(pause);
            pause = EVERY;
            if !tray::auto_update(&app) {
                continue;
            }
            // Most likely the PC is offline. The next time will do.
            let Ok(Some(update)) = find(&app) else { continue };
            if asked.as_ref() != Some(&update.version) {
                asked = Some(update.version.clone());
                offer(&app, update);
            }
        }
    });
}

/// Looks now, because the user asked, and says so if there is nothing new.
pub fn check(app: &AppHandle) {
    let app = app.clone();
    thread::spawn(move || {
        let language = tray::language(&app);
        match find(&app) {
            Ok(Some(update)) => offer(&app, update),
            Ok(None) => {
                let version = &app.package_info().version;
                let latest =
                    language.say(format!("Bạn đang dùng bản mới nhất ({version})."), format!("You have the latest version ({version})."));
                app.dialog().message(latest).title("IDE Manager").blocking_show();
            }
            Err(err) => failed(&app, language.say("Không kiểm tra được bản mới.", "Could not check for updates."), &err),
        }
    });
}

fn find(app: &AppHandle) -> Result<Option<Update>> {
    let mut update = block_on(app.updater_builder().timeout(CHECK_TIMEOUT).build()?.check())?;
    if let Some(update) = &mut update {
        update.timeout = Some(DOWNLOAD_TIMEOUT);
    }
    Ok(update)
}

/// Asks whether to install the update, and does so on a yes.
fn offer(app: &AppHandle, update: Update) {
    if !advance(app, Stage::Found(update.version.clone())) {
        return;
    }
    let language = tray::language(app);
    let (new, old) = (&update.version, &update.current_version);
    let question = language.say(
        format!("Đã có IDE Manager {new}. Bạn đang dùng bản {old}.\n\nCập nhật ngay? Ứng dụng sẽ tải bản mới, tự đóng rồi mở lại. Các phiên AI đang chạy không bị ảnh hưởng."),
        format!("IDE Manager {new} is available. You have {old}.\n\nUpdate now? The app downloads the new version, closes and opens again. Your running AI sessions are not affected."),
    );
    let buttons = MessageDialogButtons::OkCancelCustom(language.say("Cập nhật", "Update").into(), language.say("Để sau", "Not now").into());
    if app.dialog().message(question).title("IDE Manager").buttons(buttons).blocking_show()
        && advance(app, Stage::Downloading(update.version.clone()))
    {
        install(app, &update);
    }
}

/// Ends the app if all goes well: the installer puts the new version in its place and starts that.
fn install(app: &AppHandle, update: &Update) {
    let reason = tray::language(app).say("Không cập nhật được.", "The update failed.");
    // This also checks the signature.
    let installer = match block_on(update.download(|_, _| {}, || {})) {
        Ok(installer) => installer,
        Err(err) => {
            set_stage(app, Stage::Found(update.version.clone()));
            return failed(app, reason, &err);
        }
    };
    widget::save_places(app);
    // The installer cannot replace the server's program while that runs.
    let _stopped = server::stop();
    if let Err(err) = update.install(installer) {
        // The windows and the tray icon are already gone by now.
        failed(app, reason, &err);
        app.restart();
    }
}

fn failed(app: &AppHandle, what: &str, err: &tauri_plugin_updater::Error) {
    let language = tray::language(app);
    let message = format!(
        "{what}\n\n{err}\n\n{}",
        language.say("Bạn có thể tự tải bản mới từ trang phát hành.", "You can download the new version from the releases page yourself.")
    );
    let buttons =
        MessageDialogButtons::OkCancelCustom(language.say("Mở trang tải", "Open the page").into(), language.say("Đóng", "Close").into());
    if app.dialog().message(message).title("IDE Manager").kind(MessageDialogKind::Error).buttons(buttons).blocking_show() {
        let _ = tauri_plugin_opener::open_url(RELEASES, None::<&str>);
    }
}
