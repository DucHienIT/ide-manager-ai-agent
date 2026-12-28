//! Runs the server in the background for as long as the app is open. Its side of this is in
//! ../../src/desktop.ts.

use std::io::{self, BufRead, BufReader};
use std::net::TcpStream;
use std::os::windows::process::CommandExt;
use std::process::{Command, Stdio};
use std::thread;
use std::time::Duration;

use serde::Deserialize;
use url::Url;

const CREATE_NO_WINDOW: u32 = 0x0800_0000;
const RETRY: Duration = Duration::from_secs(5);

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

/// Starts the server and returns when it is gone, with whether to start it again.
fn run(on_event: &impl Fn(Event)) -> io::Result<bool> {
    let mut child = command()?
        .arg("--desktop")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .creation_flags(CREATE_NO_WINDOW)
        .spawn()?;
    // The server ends when this closes, which Windows also does if the app crashes.
    let _open = child.stdin.take();
    let mut origin = None;
    // Read to the end, not only the first line: a full pipe would bring the server to a halt.
    for line in BufReader::new(child.stdout.take().expect("stdout is piped")).split(b'\n') {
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
    let status = child.wait()?;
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
