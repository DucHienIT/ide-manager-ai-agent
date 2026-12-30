fn main() {
    // Naming the commands puts each behind a permission of its own: see capabilities/.
    let commands = tauri_build::AppManifest::new().commands(&[
        "fit",
        "hide",
        "know_sessions",
        "menu",
        "open_dashboard",
        "open_session",
        "report",
        "shrink",
    ]);
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(commands)).expect("tauri-build failed");
}
