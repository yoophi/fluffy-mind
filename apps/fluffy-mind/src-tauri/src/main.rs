#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod application;
mod domain;
mod inbound;
mod infrastructure;

use inbound::{drafts, history, mcp};
use tauri::menu::{Menu, MenuItem, Submenu};
use tauri::{Emitter, EventTarget, Manager, WindowEvent};

fn main() {
    tauri::Builder::default()
        .menu(|app| {
            let menu = Menu::default(app)?;
            drafts::extend_menu(app, &menu)?;
            let new = MenuItem::with_id(app, "new-document", "새 창", true, Some("CmdOrCtrl+N"))?;
            let open = MenuItem::with_id(app, "open-document", "열기…", true, Some("CmdOrCtrl+O"))?;
            let save = MenuItem::with_id(app, "save-document", "저장", true, Some("CmdOrCtrl+S"))?;
            let export = MenuItem::with_id(
                app,
                "export-map",
                "맵을 Markdown으로 내보내기…",
                true,
                None::<&str>,
            )?;
            let image = MenuItem::with_id(
                app,
                "export-image",
                "현재 화면을 PNG로 내보내기…",
                true,
                None::<&str>,
            )?;
            let original = MenuItem::with_id(
                app,
                "export-original",
                "원본 Markdown 내보내기…",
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
            if drafts::on_menu(app, event.id().as_ref()) {
                return;
            }
            if let Some(label) = event.id().as_ref().strip_prefix("focus-window-") {
                if let Some(window) = app.get_webview_window(label) {
                    let _ = window.unminimize();
                    let _ = window.set_focus();
                }
            } else if event.id() == "new-document" {
                let app = app.clone();
                tauri::async_runtime::spawn(async move {
                    if let Err(error) = inbound::new_document_window(app, None).await {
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
        .manage(inbound::LaunchFiles::default())
        .manage(inbound::seen_files::SeenFiles::default())
        .setup(|app| {
            app.manage(drafts::Drafts::new(app.handle())?);
            app.manage(history::History::new(app.handle(), |version| {
                serde_json::from_value::<application::DocumentData>(version.clone())
                    .is_ok_and(|data| domain::MindMap::from(data).validate().is_ok())
            })?);
            app.manage(inbound::agent::agent_windows(app.handle())?);
            if let Err(error) = mcp::start(app.handle()) {
                eprintln!("Could not start fluffy-mind MCP server: {error}");
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            if matches!(event, WindowEvent::Destroyed) {
                let _ = inbound::sync_window_menu(window.app_handle(), window.label(), None);
                window.state::<mcp::McpState>().take(window.label());
                window
                    .state::<workbench_desktop_client::AgentWindows>()
                    .retire(window.label());
                window.state::<drafts::Drafts>().release(window.label());
                window
                    .state::<inbound::seen_files::SeenFiles>()
                    .forget(window.label());
            }
        })
        .invoke_handler(tauri::generate_handler![
            inbound::sync_document_title,
            inbound::open_draft_window,
            drafts::keep_draft,
            drafts::drop_draft,
            drafts::release_draft,
            drafts::list_drafts,
            drafts::claim_draft,
            drafts::bound_draft,
            drafts::discard_draft,
            history::open_history,
            history::bind_history,
            history::record_history,
            history::list_history,
            history::read_history,
            history::forget_history,
            inbound::confirm_delete,
            inbound::open_mind_map,
            inbound::launch_mind_map,
            inbound::save_mind_map,
            inbound::save_share_copy,
            inbound::seen_files::remember_file,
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
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Opened { urls } = &event {
                for path in urls.iter().filter_map(|url| url.to_file_path().ok()) {
                    app.state::<inbound::LaunchFiles>().open(app, path);
                }
            }
            if matches!(event, tauri::RunEvent::Exit) {
                tauri::async_runtime::block_on(
                    app.state::<workbench_desktop_client::AgentWindows>()
                        .shutdown(),
                );
            }
        });
}
