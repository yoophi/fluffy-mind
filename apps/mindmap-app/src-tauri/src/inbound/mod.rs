pub mod mcp;

use crate::{
    application::{open_document, save_document},
    domain::MindMap,
    infrastructure::{DocumentData, JsonFileStore},
};
use serde::Serialize;
use std::path::Path;
use std::sync::atomic::{AtomicU64, Ordering};
use tauri::{AppHandle, WebviewWindow, WebviewWindowBuilder};
use tauri_plugin_dialog::DialogExt;

pub async fn new_document_window(app: AppHandle) -> Result<(), String> {
    static NEXT_WINDOW: AtomicU64 = AtomicU64::new(1);
    let mut config = app.config().app.windows[0].clone();
    config.label = format!("document-{}", NEXT_WINDOW.fetch_add(1, Ordering::Relaxed));
    WebviewWindowBuilder::from_config(&app, &config)
        .and_then(|builder| builder.build())
        .map(|_| ())
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub async fn confirm_unsaved_changes(window: WebviewWindow) -> Result<String, String> {
    use tauri_plugin_dialog::{MessageDialogButtons, MessageDialogResult};
    tauri::async_runtime::spawn_blocking(move || {
        let result = window
            .dialog()
            .message("Save changes to this document before continuing?")
            .title("Unsaved changes")
            .parent(&window)
            .buttons(MessageDialogButtons::YesNoCancelCustom(
                "Save".into(),
                "Discard".into(),
                "Cancel".into(),
            ))
            .blocking_show_with_result();
        match result {
            MessageDialogResult::Custom(choice) => choice,
            MessageDialogResult::Yes => "Save".into(),
            MessageDialogResult::No => "Discard".into(),
            _ => "Cancel".into(),
        }
    })
    .await
    .map_err(|error| error.to_string())
}

#[derive(Serialize)]
pub struct OpenedDocument {
    document: DocumentData,
    path: String,
}

#[tauri::command]
pub async fn open_mind_map(window: WebviewWindow) -> Result<Option<OpenedDocument>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let Some(selected) = window
            .dialog()
            .file()
            .set_parent(&window)
            .set_title("Open mind map")
            .add_filter("fluffy-mind document", &["json"])
            .blocking_pick_file()
        else {
            return Ok(None);
        };
        let path = selected.into_path().map_err(|error| error.to_string())?;
        let document = open_document(&JsonFileStore::new(path.clone()))?;
        Ok(Some(OpenedDocument {
            document: DocumentData::from(&document),
            path: path.to_string_lossy().into_owned(),
        }))
    })
    .await
    .map_err(|error| error.to_string())?
}

#[tauri::command]
pub async fn save_mind_map(
    window: WebviewWindow,
    document: DocumentData,
    previous_path: Option<String>,
) -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let document = MindMap::from(document);
        if let Some(path) = previous_path {
            save_document(&JsonFileStore::new(Path::new(&path).to_owned()), &document)?;
            return Ok(Some(path));
        }
        let dialog = window
            .dialog()
            .file()
            .set_parent(&window)
            .set_title("Save mind map")
            .add_filter("fluffy-mind document", &["json"])
            .set_file_name("Untitled.mindmap.json");
        let Some(selected) = dialog.blocking_save_file() else {
            return Ok(None);
        };
        let path = selected.into_path().map_err(|error| error.to_string())?;
        save_document(&JsonFileStore::new(path.clone()), &document)?;
        Ok(Some(path.to_string_lossy().into_owned()))
    })
    .await
    .map_err(|error| error.to_string())?
}
