//! Runs the server in the background for as long as the app is open. Its side of this is in
//! ../../src/desktop.ts.

use std::io::{self, BufRead, BufReader};
use std::net::TcpStream;
use std::os::windows::process::CommandExt;
use std::process::{Child, Command, Stdio};
use std::sync::{Mutex, MutexGuard};
use std::thread;
use std::time::Duration;

use serde::Deserialize;
use url::Url;

const CREATE_NO_WINDOW: u32 = 0x0800_0000;
const RETRY: Duration = Duration::from_secs(5);

/// The server while it runs. Its stdin is in here too: the server ends when that closes, which Windows
/// also does if the app crashes.
static RUNNING: Mutex<Option<Child>> = Mutex::new(None);

pub enum Event {
    /// The dashboard is served here.
    Ready(Url),
    /// The server cannot run, in words for the user.
    Failed(String),
}

/// The line of JSON that the server starts with.
#[derive(Deserialize)]
#[serde(rename_all = "lowercase")]
enum Message {
    Origin(Url),
    Error(String),
}

pub fn keep_running(on_event: impl Fn(Event) + Send + 'static) {
    thread::spawn(move || {
        loop {
            match run(&on_event) {
                Ok(true) => thread::sleep(RETRY),
                Ok(false) => return,
                Err(err) => return on_event(Event::Failed(format!("IDE Manager: {err}"))),
            }
        }
    });
}

/// Stops the server and returns once its program is no longer in use. No other is started for as long
/// as what this returns is kept.
pub fn stop() -> MutexGuard<'static, Option<Child>> {
    let mut running = RUNNING.lock().unwrap();
    if let Some(mut child) = running.take() {
        let _ = child.kill();
        let _ = child.wait();
    }
    running
}

/// Starts the server and returns when it is gone, with whether to start it again.
fn run(on_event: &impl Fn(Event)) -> io::Result<bool> {
    let stdout = {
        let mut running = RUNNING.lock().unwrap();
        let mut child = command()?
            .arg("--desktop")
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()?;
        let stdout = child.stdout.take().expect("stdout is piped");
        *running = Some(child);
        stdout
    };
    let mut origin = None;
    // Read to the end, not only the first line: a full pipe would bring the server to a halt.
    for line in BufReader::new(stdout).split(b'\n') {
        match serde_json::from_slice(&line?) {
            Ok(Message::Origin(url)) if origin.is_none() => {
                origin = Some(url.clone());
                on_event(Event::Ready(url));
            }
            Ok(Message::Error(reason)) if origin.is_none() => {
                on_event(Event::Failed(reason));
                return Ok(false);
            }
            // What it would write to a console.
            _ => {}
        }
    }
    // It has closed its stdout, so it is ending. `stop` waits here too, unless it was what ended it.
    let status = match RUNNING.lock().unwrap().take() {
        Some(mut child) => child.wait()?,
        None => return Ok(true),
    };
    let Some(origin) = origin else {
        return Err(io::Error::other(format!("server: {status}")));
    };
    if status.success() {
        // Another copy, started by hand, already serves the dashboard. Take over once it is closed.
        while answers(&origin) {
            thread::sleep(RETRY);
        }
    }
    Ok(true)
}

fn answers(origin: &Url) -> bool {
    origin
        .socket_addrs(|| None)
        .is_ok_and(|addresses| addresses.iter().any(|address| TcpStream::connect_timeout(address, Duration::from_secs(2)).is_ok()))
}

/// The server that was installed with the app, by its full path.
#[cfg(not(debug_assertions))]
fn command() -> io::Result<Command> {
    Ok(Command::new(std::env::current_exe()?.with_file_name("ide-manager-server.exe")))
}

/// The server's source, so that a change in it needs no build.
#[cfg(debug_assertions)]
fn command() -> io::Result<Command> {
    let mut node = Command::new("node");
    node.arg(concat!(env!("CARGO_MANIFEST_DIR"), "/../src/server.ts"));
    Ok(node)
}
