#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod application;
mod domain;
mod inbound;
mod infrastructure;

use inbound::mcp;
use tauri::{Manager, WindowEvent};

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(mcp::InitialMaps::default())
        .setup(|app| {
            if let Err(error) = mcp::start(app.handle()) {
                eprintln!("Could not start Mindmap MCP server: {error}");
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            if matches!(event, WindowEvent::Destroyed) {
                window.state::<mcp::InitialMaps>().take(window.label());
            }
        })
        .invoke_handler(tauri::generate_handler![
            inbound::open_mind_map,
            inbound::save_mind_map,
            mcp::take_initial_mind_map
        ])
        .run(tauri::generate_context!())
        .expect("failed to run Mindmap");
}
