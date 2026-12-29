//! Goes to where a session is open: its tab in the editor, its thread in the Codex app, or the window
//! of its terminal.

use std::collections::HashMap;
use std::error::Error;
use std::ffi::OsStr;
use std::mem::size_of;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::thread;
use std::time::{Duration, Instant};

use serde::Deserialize;
use windows::Win32::Foundation::{CloseHandle, FILETIME, HANDLE, HWND, LPARAM};
use windows::Win32::System::Diagnostics::ToolHelp::{
    CreateToolhelp32Snapshot, PROCESSENTRY32W, Process32FirstW, Process32NextW, TH32CS_SNAPPROCESS,
};
use windows::Win32::System::Threading::{
    GetProcessTimes, OpenProcess, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION, QueryFullProcessImageNameW,
};
use windows::Win32::UI::WindowsAndMessaging::{
    ASFW_ANY, AllowSetForegroundWindow, EnumWindows, GA_ROOTOWNER, GetAncestor, GetClassNameW, GetForegroundWindow, GetWindowTextW,
    GetWindowThreadProcessId, IsIconic, IsWindowVisible, SW_RESTORE, SetForegroundWindow, ShowWindow,
};
use windows::core::{BOOL, PWSTR};

type Outcome<T> = Result<T, Box<dyn Error>>;

/// What the widget's page knows about a session. None of it is trusted with more than naming a
/// session, a process and a folder: which program is started is for this file to say.
#[derive(Deserialize)]
pub struct Session {
    id: Option<String>,
    /// The agent's process. Codex and Gemini do not tell.
    pid: Option<u32>,
    folder: String,
    /// `entrypoint` in ../../src/types.ts.
    from: Option<String>,
}

/// An agent's extension for VS Code and the editors made from it.
struct Extension {
    /// How its sessions say where they were opened.
    from: &'static str,
    /// Its program, for sessions that do not tell their process.
    program: &'static str,
    /// What follows the editor's scheme in a link to a session, up to the session's id.
    link: &'static str,
}

const EXTENSIONS: [Extension; 2] = [
    Extension { from: "claude-vscode", program: "claude.exe", link: "anthropic.claude-code/open?session=" },
    Extension { from: "codex_vscode", program: "codex.exe", link: "openai.chatgpt/local/" },
];

/// The editors those extensions run in, by program, and the scheme of their links.
const EDITORS: [(&str, &str); 6] = [
    ("Code.exe", "vscode"),
    ("Code - Insiders.exe", "vscode-insiders"),
    ("VSCodium.exe", "vscodium"),
    ("Cursor.exe", "cursor"),
    ("Windsurf.exe", "windsurf"),
    ("Antigravity.exe", "antigravity"),
];

/// How long an editor may take to bring up a window. One that has to be opened first takes a while.
const EDITOR_TIMEOUT: Duration = Duration::from_secs(10);

/// Refuses when it cannot tell where the session is. The page then shows the session's details.
#[tauri::command(async)]
pub fn open_session(session: Session) -> Result<(), String> {
    go_to(&session).map_err(|err| err.to_string())
}

fn go_to(session: &Session) -> Outcome<()> {
    let from = session.from.as_deref().unwrap_or_default();
    if from == "Codex Desktop" {
        let link = format!("codex://threads/{}", safe_id(session)?);
        // The click was on the widget, so only the widget can let another program come to the front.
        let _ = unsafe { AllowSetForegroundWindow(ASFW_ANY) };
        return Ok(tauri_plugin_opener::open_url(link, None::<&str>)?);
    }
    let processes = Processes::list()?;
    let Some(extension) = EXTENSIONS.iter().find(|extension| extension.from == from) else {
        let pid = session.pid.ok_or("the session does not tell its process")?;
        return bring_forward(window_of(&processes.line(pid), &session.folder).ok_or("the session has no window")?);
    };
    let (editor, scheme) = match session.pid {
        Some(pid) => processes.editor_of(pid),
        None => processes.named(extension.program).find_map(|pid| processes.editor_of(pid)),
    }
    .ok_or("the session's editor is not running")?;
    open_in_editor(&editor, &session.folder, &format!("{scheme}://{}{}", extension.link, safe_id(session)?))
}

/// The session's id, if it can go into a link as it is.
fn safe_id(session: &Session) -> Outcome<&str> {
    let id = session.id.as_deref().unwrap_or_default();
    let is_safe = !id.is_empty() && id.chars().all(|sign| sign.is_ascii_alphanumeric() || sign == '-');
    if is_safe { Ok(id) } else { Err("the session has no usable id".into()) }
}

/// Opens a link in the window that has the folder open. The editor hands a link to whichever of its
/// windows has the focus. In another one the extension would open the session a second time, away
/// from its project, so the right window comes first, and without it there is no link.
fn open_in_editor(editor: &Path, folder: &str, link: &str) -> Outcome<()> {
    let folder = Path::new(folder);
    if !folder.is_absolute() || !folder.is_dir() {
        return Err("the session's folder is gone".into());
    }
    let _ = unsafe { AllowSetForegroundWindow(ASFW_ANY) };
    let until = Instant::now() + EDITOR_TIMEOUT;
    pass_on(editor, [folder])?;
    // The widget was in front until now, so an editor there can only be the window just asked for.
    while program_in_front().as_deref() != Some(editor) {
        if Instant::now() > until {
            return Err("the editor did not come to the front".into());
        }
        thread::sleep(Duration::from_millis(20));
    }
    Ok(pass_on(editor, ["--open-url", "--", link])?)
}

/// Starts the editor once more, which hands these over to the copy that is already running and ends.
/// That takes it two seconds, long after they have been acted on, so there is no waiting for it.
fn pass_on<T: AsRef<OsStr>>(editor: &Path, args: impl IntoIterator<Item = T>) -> std::io::Result<()> {
    // An app started from inside such an editor may have this, and the editor would be a bare Node.js.
    Command::new(editor).args(args).env_remove("ELECTRON_RUN_AS_NODE").spawn().map(drop)
}

// ---------- processes ----------

struct Process {
    parent: u32,
    name: String,
}

struct Processes(HashMap<u32, Process>);

impl Processes {
    fn list() -> windows::core::Result<Self> {
        let mut found = HashMap::new();
        unsafe {
            let snapshot = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0)?;
            let mut entry = PROCESSENTRY32W { dwSize: size_of::<PROCESSENTRY32W>() as u32, ..Default::default() };
            let mut next = Process32FirstW(snapshot, &mut entry);
            while next.is_ok() {
                found.insert(entry.th32ProcessID, Process { parent: entry.th32ParentProcessID, name: text(&entry.szExeFile) });
                next = Process32NextW(snapshot, &mut entry);
            }
            let _ = CloseHandle(snapshot);
        }
        Ok(Self(found))
    }

    fn named(&self, name: &str) -> impl Iterator<Item = u32> {
        self.0.iter().filter(move |(_, process)| process.name.eq_ignore_ascii_case(name)).map(|(pid, _)| *pid)
    }

    /// A process, the one that started it, and so on up to the desktop, which is where people start things.
    fn line(&self, pid: u32) -> Vec<u32> {
        let mut line = Vec::new();
        let mut next = pid;
        while let Some(process) = self.0.get(&next) {
            if line.contains(&next) || process.name.eq_ignore_ascii_case("explorer.exe") {
                break;
            }
            // The number of a parent that has ended may by now be that of a stranger.
            if let Some(child) = line.last()
                && started(next).zip(started(*child)).is_some_and(|(parent, child)| parent > child)
            {
                break;
            }
            line.push(next);
            next = process.parent;
        }
        line
    }

    /// The editor that a process runs in, with the scheme of its links.
    fn editor_of(&self, pid: u32) -> Option<(PathBuf, &'static str)> {
        self.line(pid).into_iter().find_map(|pid| Some((program(pid)?, scheme_of(&self.0.get(&pid)?.name)?)))
    }
}

fn scheme_of(name: &str) -> Option<&'static str> {
    EDITORS.iter().find(|(editor, _)| editor.eq_ignore_ascii_case(name)).map(|(_, scheme)| *scheme)
}

/// Asks something of a process; `None` if it is gone or belongs to someone else.
fn ask<T>(pid: u32, question: impl FnOnce(HANDLE) -> Option<T>) -> Option<T> {
    unsafe {
        let process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid).ok()?;
        let answer = question(process);
        let _ = CloseHandle(process);
        answer
    }
}

/// The full path of a process's program.
fn program(pid: u32) -> Option<PathBuf> {
    ask(pid, |process| {
        let mut path = [0u16; 1024];
        let mut length = path.len() as u32;
        unsafe { QueryFullProcessImageNameW(process, PROCESS_NAME_WIN32, PWSTR(path.as_mut_ptr()), &mut length) }.ok()?;
        Some(text(&path).into())
    })
}

fn started(pid: u32) -> Option<u64> {
    ask(pid, |process| {
        let [mut created, mut ended, mut kernel, mut user] = [FILETIME::default(); 4];
        unsafe { GetProcessTimes(process, &mut created, &mut ended, &mut kernel, &mut user) }.ok()?;
        Some((u64::from(created.dwHighDateTime) << 32) | u64::from(created.dwLowDateTime))
    })
}

// ---------- windows ----------

/// The window that shows the first of these processes that has one.
fn window_of(line: &[u32], folder: &str) -> Option<HWND> {
    let windows = windows();
    // Windows Terminal: one process for all its windows, but each console in it has a hidden window
    // of its own, which belongs to the one it is shown in.
    let terminal = |pid: &u32| {
        let console = windows.iter().find(|window| owner(**window) == *pid && class(**window) == "PseudoConsoleWindow")?;
        let shown_in = unsafe { GetAncestor(*console, GA_ROOTOWNER) };
        is_shown(shown_in).then_some(shown_in)
    };
    line.iter().find_map(terminal).or_else(|| {
        line.iter().find_map(|pid| {
            let shown: Vec<HWND> = windows.iter().copied().filter(|window| owner(*window) == *pid && is_shown(*window)).collect();
            let titles: Vec<String> = shown.iter().map(|window| title(*window)).collect();
            shown.get(best(&titles, folder)).copied()
        })
    })
}

/// Which of an editor's windows a terminal in this folder is likely to be in. Their titles name the
/// project, which is the folder itself or one above it. If none does, the one used last.
fn best(titles: &[String], folder: &str) -> usize {
    let is_named = |title: &String, name: &str| title.split(" - ").any(|part| part.eq_ignore_ascii_case(name));
    let names = folder.split(['\\', '/']).filter(|name| !name.is_empty());
    names.rev().find_map(|name| titles.iter().position(|title| is_named(title, name))).unwrap_or(0)
}

/// All top-level windows, those in front first.
fn windows() -> Vec<HWND> {
    unsafe extern "system" fn add(window: HWND, found: LPARAM) -> BOOL {
        unsafe { (*(found.0 as *mut Vec<HWND>)).push(window) };
        true.into()
    }
    let mut found: Vec<HWND> = Vec::new();
    let _ = unsafe { EnumWindows(Some(add), LPARAM(&raw mut found as isize)) };
    found
}

fn bring_forward(window: HWND) -> Outcome<()> {
    unsafe {
        if IsIconic(window).as_bool() {
            let _ = ShowWindow(window, SW_RESTORE);
        }
        if SetForegroundWindow(window).as_bool() { Ok(()) } else { Err("the window did not come to the front".into()) }
    }
}

fn program_in_front() -> Option<PathBuf> {
    program(owner(unsafe { GetForegroundWindow() }))
}

/// The process that a window belongs to. For a console it is the program that runs in it.
fn owner(window: HWND) -> u32 {
    let mut pid = 0;
    unsafe { GetWindowThreadProcessId(window, Some(&mut pid)) };
    pid
}

fn is_shown(window: HWND) -> bool {
    unsafe { IsWindowVisible(window) }.as_bool() && !title(window).is_empty()
}

fn title(window: HWND) -> String {
    let mut title = [0u16; 512];
    unsafe { GetWindowTextW(window, &mut title) };
    text(&title)
}

fn class(window: HWND) -> String {
    let mut class = [0u16; 256];
    unsafe { GetClassNameW(window, &mut class) };
    text(&class)
}

/// Up to the zero at its end.
fn text(units: &[u16]) -> String {
    String::from_utf16_lossy(units.split(|unit| *unit == 0).next().unwrap_or_default())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn session(id: &str) -> Session {
        Session { id: Some(id.into()), pid: None, folder: String::new(), from: None }
    }

    #[test]
    fn only_a_plain_id_gets_into_a_link() {
        assert_eq!(safe_id(&session("06b6f1e0-690b-4e9b")).unwrap(), "06b6f1e0-690b-4e9b");
        for id in ["", "a&prompt=x", "a/../b", "a b", "a%20b", "é"] {
            assert!(safe_id(&session(id)).is_err(), "{id}");
        }
    }

    #[test]
    fn an_editor_is_known_by_its_program() {
        assert_eq!(scheme_of("code.exe"), Some("vscode"));
        assert_eq!(scheme_of("Cursor.exe"), Some("cursor"));
        assert_eq!(scheme_of("WindowsTerminal.exe"), None);
    }

    #[test]
    fn a_line_of_processes_ends_at_the_desktop() {
        // Numbers that no process has: they are not multiples of four.
        let process = |parent, name: &str| Process { parent, name: name.into() };
        let processes = Processes(HashMap::from([
            (11, process(13, "claude.exe")),
            (13, process(15, "pwsh.exe")),
            (15, process(17, "Explorer.EXE")),
            (17, process(0, "winlogon.exe")),
            (21, process(23, "a.exe")),
            (23, process(21, "b.exe")),
        ]));
        assert_eq!(processes.line(11), [11, 13]);
        assert_eq!(processes.line(21), [21, 23]);
        assert_eq!(processes.line(99), [0u32; 0]);
    }

    #[test]
    fn this_program_is_found_among_the_processes() {
        let processes = Processes::list().unwrap();
        let line = processes.line(std::process::id());
        assert_eq!(line[0], std::process::id());
        assert!(line.len() > 1, "cargo should be above it");
        assert_eq!(program(line[0]).unwrap(), std::env::current_exe().unwrap());
    }

    #[test]
    fn a_window_is_picked_by_the_project_in_its_title() {
        let titles = ["a.ts - shop - Visual Studio Code", "Fix it - DEMO - Visual Studio Code"].map(String::from);
        assert_eq!(best(&titles, r"c:\_PROJECT\DEMO"), 1);
        assert_eq!(best(&titles, r"c:\_PROJECT\demo\src\ui"), 1);
        assert_eq!(best(&titles, "d:/work/shop"), 0);
        assert_eq!(best(&titles, r"d:\elsewhere"), 0);
    }
}
