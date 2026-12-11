pub mod agent;
pub mod mcp;

use crate::{
    application::{CanvasLayout, Document, DocumentData, MarkdownSource},
    infrastructure::{extension, read_document, write_bytes, write_document, write_text},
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

/// WKWebView in Tauri has no confirm panel, so `window.confirm()` always returns false there.
#[tauri::command]
pub async fn confirm_delete(window: WebviewWindow, descendants: usize) -> Result<bool, String> {
    use tauri_plugin_dialog::MessageDialogButtons;
    tauri::async_runtime::spawn_blocking(move || {
        window
            .dialog()
            .message(format!(
                "Delete this topic and its {descendants} descendants?"
            ))
            .title("Delete topic")
            .parent(&window)
            .buttons(MessageDialogButtons::OkCancelCustom(
                "Delete".into(),
                "Cancel".into(),
            ))
            .blocking_show()
    })
    .await
    .map_err(|error| error.to_string())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenedDocument {
    layout: Option<CanvasLayout>,
    source_markdown: Option<MarkdownSource>,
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
            .add_filter(
                "fluffy-mind document",
                &["yaml", "yml", "json", "md", "markdown"],
            )
            .blocking_pick_file()
        else {
            return Ok(None);
        };
        let path = selected.into_path().map_err(|error| error.to_string())?;
        // The agent session of a document is looked up by this path, so it must not depend on how the file was reached.
        let path = path.canonicalize().unwrap_or(path);
        let document = read_document(&path)?;
        Ok(Some(OpenedDocument {
            document: DocumentData::from(&document.map),
            layout: document.layout,
            source_markdown: document.source_markdown,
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
    layout: Option<CanvasLayout>,
    source_markdown: Option<MarkdownSource>,
) -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let mut file = Document::new(document.into());
        file.layout = layout;
        file.source_markdown = source_markdown;
        let previous = previous_path.as_deref().map(Path::new);
        if let Some(path) = previous.filter(|p| matches!(extension(p).as_str(), "yaml" | "yml")) {
            write_document(path, &file)?;
            return Ok(previous_path);
        }
        let stem = previous
            .and_then(Path::file_stem)
            .and_then(|s| s.to_str())
            .unwrap_or("Untitled");
        let name = format!("{}.mindmap.yaml", stem.trim_end_matches(".mindmap"));
        let mut dialog = window
            .dialog()
            .file()
            .set_parent(&window)
            .set_title("Save mind map")
            .add_filter("fluffy-mind YAML", &["yaml", "yml"])
            .set_file_name(name);
        if let Some(dir) = previous.and_then(Path::parent) {
            dialog = dialog.set_directory(dir);
        }
        let Some(selected) = dialog.blocking_save_file() else {
            return Ok(None);
        };
        let path = selected.into_path().map_err(|error| error.to_string())?;
        write_document(&path, &file)?;
        let path = path.canonicalize().unwrap_or(path);
        Ok(Some(path.to_string_lossy().into_owned()))
    })
    .await
    .map_err(|error| error.to_string())?
}

#[tauri::command]
pub async fn export_markdown(
    window: WebviewWindow,
    filename: String,
    text: String,
) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let name = Path::new(&filename)
            .file_name()
            .and_then(|s| s.to_str())
            .unwrap_or("Mind map.md");
        let Some(selected) = window
            .dialog()
            .file()
            .set_parent(&window)
            .set_title("Export Markdown")
            .add_filter("Markdown", &["md", "markdown"])
            .set_file_name(name)
            .blocking_save_file()
        else {
            return Ok(());
        };
        let path = selected.into_path().map_err(|e| e.to_string())?;
        if !matches!(extension(&path).as_str(), "md" | "markdown") {
            return Err("Choose a Markdown filename.".into());
        }
        write_text(&path, &text)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn export_png(
    window: WebviewWindow,
    request: tauri::ipc::Request<'_>,
) -> Result<(), String> {
    let tauri::ipc::InvokeBody::Raw(png) = request.body() else {
        return Err("Expected PNG bytes.".into());
    };
    let png = png.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let Some(selected) = window
            .dialog()
            .file()
            .set_parent(&window)
            .set_title("Export View as PNG")
            .add_filter("PNG image", &["png"])
            .set_file_name("Mind map.png")
            .blocking_save_file()
        else {
            return Ok(());
        };
        let path = selected.into_path().map_err(|e| e.to_string())?;
        if extension(&path) != "png" {
            return Err("Choose a .png filename.".into());
        }
        write_bytes(&path, &png)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn set_original_export_available(
    window: WebviewWindow,
    item: tauri::State<'_, tauri::menu::MenuItem<tauri::Wry>>,
    available: bool,
) -> Result<(), String> {
    if window.is_focused().map_err(|e| e.to_string())? {
        item.set_enabled(available).map_err(|e| e.to_string())?;
    }
    Ok(())
}
