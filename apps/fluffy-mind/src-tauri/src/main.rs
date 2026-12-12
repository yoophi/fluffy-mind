#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod application;
mod domain;
mod inbound;
mod infrastructure;

use inbound::mcp;
use tauri::menu::{Menu, MenuItem, Submenu};
use tauri::{Emitter, EventTarget, Manager, WindowEvent};

fn main() {
    let builder = tauri::Builder::default();
    // Keep menu accelerators active in every window, including newly opened documents.
    #[cfg(windows)]
    let builder = builder.plugin(
        tauri::plugin::Builder::<_, ()>::new("hide-menu-bar")
            .on_window_ready(|window| {
                if let Err(error) = window.hide_menu() {
                    eprintln!("Could not hide the menu bar: {error}");
                }
            })
            .build(),
    );
    builder
        .menu(|app| {
            let menu = Menu::default(app)?;
            let new =
                MenuItem::with_id(app, "new-document", "New Window", true, Some("CmdOrCtrl+N"))?;
            let open = MenuItem::with_id(app, "open-document", "Open…", true, Some("CmdOrCtrl+O"))?;
            let save = MenuItem::with_id(app, "save-document", "Save", true, Some("CmdOrCtrl+S"))?;
            let export = MenuItem::with_id(
                app,
                "export-map",
                "Export Map as Markdown…",
                true,
                None::<&str>,
            )?;
            let image = MenuItem::with_id(
                app,
                "export-image",
                "Export View as PNG…",
                true,
                None::<&str>,
            )?;
            let original = MenuItem::with_id(
                app,
                "export-original",
                "Export Original Markdown…",
                false,
                None::<&str>,
            )?;
            app.manage(original.clone());
            let actions: &[&dyn tauri::menu::IsMenuItem<_>] =
                &[&new, &open, &save, &export, &original, &image];
            for item in menu.items()? {
                if let Some(file) = item.as_submenu() {
                    if file.text()? == "File" {
                        file.insert_items(actions, 0)?;
                        return Ok(menu);
                    }
                }
            }
            menu.prepend(&Submenu::with_items(app, "File", true, actions)?)?;
            Ok(menu)
        })
        .on_menu_event(|app, event| {
            if event.id() == "new-document" {
                let app = app.clone();
                tauri::async_runtime::spawn(async move {
                    if let Err(error) = inbound::new_document_window(app).await {
                        eprintln!("Could not open a new window: {error}");
                    }
                });
            } else if let Some(window) = app
                .webview_windows()
                .into_values()
                .find(|window| window.is_focused().unwrap_or(false))
            {
                if matches!(
                    event.id().as_ref(),
                    "open-document"
                        | "save-document"
                        | "export-map"
                        | "export-original"
                        | "export-image"
                ) {
                    let _ = app.emit_to(
                        EventTarget::window(window.label()),
                        "document-action",
                        event.id().as_ref(),
                    );
                }
            }
        })
        .plugin(tauri_plugin_dialog::init())
        .manage(mcp::McpState::default())
        .setup(|app| {
            app.manage(inbound::agent::Desktop::new(app.handle())?);
            if let Err(error) = mcp::start(app.handle()) {
                eprintln!("Could not start fluffy-mind MCP server: {error}");
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            if matches!(event, WindowEvent::Destroyed) {
                window.state::<mcp::McpState>().take(window.label());
                window
                    .state::<inbound::agent::Desktop>()
                    .retire(window.label());
            }
        })
        .invoke_handler(tauri::generate_handler![
            inbound::confirm_unsaved_changes,
            inbound::confirm_delete,
            inbound::open_mind_map,
            inbound::save_mind_map,
            inbound::export_markdown,
            inbound::save_png,
            inbound::set_original_export_available,
            inbound::agent::agent_connection,
            mcp::mcp_url,
            mcp::finish_editor_request,
            mcp::take_initial_mind_map
        ])
        .build(tauri::generate_context!())
        .expect("failed to build fluffy-mind")
        .run(|app, event| {
            if let tauri::RunEvent::ExitRequested { api, .. } = event {
                let windows = app.webview_windows();
                if !windows.is_empty() {
                    api.prevent_exit();
                    for window in windows.into_values() {
                        let _ = window.close();
                    }
                }
            } else if matches!(event, tauri::RunEvent::Exit) {
                tauri::async_runtime::block_on(app.state::<inbound::agent::Desktop>().shutdown());
            }
        });
}
