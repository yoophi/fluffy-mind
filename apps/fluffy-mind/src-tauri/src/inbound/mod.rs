pub mod agent;
pub mod drafts;
pub mod history;
pub mod mcp;
pub mod seen_files;

use crate::{
    application::{CanvasLayout, Document, DocumentData, MarkdownSource},
    infrastructure::{
        extension, file_history, read_document, write_bytes, write_text, write_with_history,
    },
};
use seen_files::SeenFiles;
use serde::Serialize;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use tauri::{AppHandle, Manager, WebviewWindow, WebviewWindowBuilder};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogResult};

// AppKit maintains the Window menu from native window titles. Other desktops
// share Tauri's application menu, with one entry per live window label.
pub fn sync_window_menu(app: &AppHandle, label: &str, title: Option<&str>) -> tauri::Result<()> {
    use tauri::menu::{MenuItem, WINDOW_SUBMENU_ID};
    if cfg!(target_os = "macos") {
        return Ok(());
    }
    let Some(item) = app.menu().and_then(|menu| menu.get(WINDOW_SUBMENU_ID)) else {
        return Ok(());
    };
    let menu = item.as_submenu_unchecked();
    let id = format!("focus-window-{label}");
    let text = title.map(|title| title.replace('&', "&&"));
    match (menu.get(&id), text) {
        (Some(entry), Some(text)) => entry.as_menuitem_unchecked().set_text(text),
        (Some(entry), None) => menu.remove(entry.as_menuitem_unchecked()),
        (None, Some(text)) => menu.append(&MenuItem::with_id(app, id, text, true, None::<&str>)?),
        (None, None) => Ok(()),
    }
}

#[tauri::command]
pub fn sync_document_title(window: WebviewWindow, title: String) -> tauri::Result<()> {
    window.set_title(&title)?;
    sync_window_menu(window.app_handle(), window.label(), Some(&title))
}

/// What a new document window loads instead of a blank map.
pub enum Source {
    File(PathBuf),
    /// The id of a kept draft.
    Draft(String),
}

pub async fn new_document_window(app: AppHandle, source: Option<Source>) -> Result<(), String> {
    static NEXT_WINDOW: AtomicU64 = AtomicU64::new(1);
    let mut config = app.config().app.windows[0].clone();
    config.label = format!("document-{}", NEXT_WINDOW.fetch_add(1, Ordering::Relaxed));
    let launch = app.state::<LaunchFiles>();
    let drafts = app.state::<drafts::Drafts>();
    match source {
        Some(Source::File(path)) => {
            launch
                .0
                .lock()
                .unwrap()
                .0
                .insert(config.label.clone(), path);
        }
        Some(Source::Draft(id)) => {
            drafts.claim(&config.label, &id)?;
        }
        None => {}
    }
    WebviewWindowBuilder::from_config(&app, &config)
        .and_then(|builder| builder.build())
        .map(|_| ())
        .map_err(|error| {
            launch.0.lock().unwrap().0.remove(&config.label);
            drafts.release(&config.label);
            error.to_string()
        })
}

#[tauri::command]
pub async fn open_draft_window(app: AppHandle, id: String) -> Result<(), String> {
    new_document_window(app, Some(Source::Draft(id))).await
}

/// Files Finder or `open -a` handed to the app, keyed by the window that loads them,
/// and whether the first window has already asked for its file.
#[derive(Default)]
pub struct LaunchFiles(pub std::sync::Mutex<(std::collections::HashMap<String, PathBuf>, bool)>);

impl LaunchFiles {
    /// Routes a file to the first window while that window is still starting, otherwise to a new window.
    pub fn open(&self, app: &AppHandle, path: PathBuf) {
        let mut state = self.0.lock().unwrap();
        if !state.1 && !state.0.contains_key("main") {
            state.0.insert("main".into(), path);
            return;
        }
        drop(state);
        let app = app.clone();
        tauri::async_runtime::spawn(async move {
            if let Err(error) = new_document_window(app, Some(Source::File(path))).await {
                eprintln!("Could not open the document: {error}");
            }
        });
    }
}

/// Hands a window its launch file once, so a reload keeps the document being edited.
#[tauri::command]
pub fn launch_mind_map(
    window: WebviewWindow,
    files: tauri::State<LaunchFiles>,
) -> Result<Option<OpenedDocument>, String> {
    let path = {
        let mut state = files.0.lock().unwrap();
        state.1 |= window.label() == "main";
        state.0.remove(window.label())
    };
    path.map(|path| opened(&window, path)).transpose()
}

fn opened(window: &WebviewWindow, path: PathBuf) -> Result<OpenedDocument, String> {
    // The agent session of a document is looked up by this path, so it must not depend on how the file was reached.
    let path = path.canonicalize().unwrap_or(path);
    window.state::<SeenFiles>().remember(window.label(), &path);
    let document = read_document(&path)?;
    Ok(OpenedDocument {
        document: DocumentData::from(&document.map),
        layout: document.layout,
        source_markdown: document.source_markdown,
        path: path.to_string_lossy().into_owned(),
    })
}

/// WKWebView in Tauri has no confirm panel, so `window.confirm()` always returns false there.
#[tauri::command]
pub async fn confirm_delete(window: WebviewWindow, descendants: usize) -> Result<bool, String> {
    tauri::async_runtime::spawn_blocking(move || {
        window
            .dialog()
            .message(format!("이 토픽과 하위 토픽 {descendants}개를 삭제할까요?"))
            .title("토픽 삭제")
            .parent(&window)
            .buttons(MessageDialogButtons::OkCancelCustom(
                "삭제".into(),
                "취소".into(),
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
            .set_title("마인드맵 열기")
            .add_filter(
                "fluffy-mind 문서",
                &["fluffymind", "yaml", "yml", "json", "md", "markdown"],
            )
            .blocking_pick_file()
        else {
            return Ok(None);
        };
        let path = selected.into_path().map_err(|error| error.to_string())?;
        opened(&window, path).map(Some)
    })
    .await
    .map_err(|error| error.to_string())?
}

const SAVE_AS: &str = "다른 이름으로 저장";
const OVERWRITE: &str = "덮어쓰기";

fn ask_about_change(window: &WebviewWindow, path: &Path) -> MessageDialogResult {
    let name = path.file_name().unwrap_or_default().to_string_lossy();
    window
        .dialog()
        .message(format!(
            "‘{name}’ 파일이 이 창에서 연 뒤에 다른 곳에서 바뀌었습니다. 덮어쓰면 그 변경이 사라집니다."
        ))
        .title("파일이 바뀌었습니다")
        .parent(window)
        .buttons(MessageDialogButtons::YesNoCancelCustom(
            SAVE_AS.into(),
            OVERWRITE.into(),
            "취소".into(),
        ))
        .blocking_show_with_result()
}

#[tauri::command]
pub async fn save_mind_map(
    window: WebviewWindow,
    document: DocumentData,
    previous_path: Option<String>,
    layout: Option<CanvasLayout>,
    source_markdown: Option<MarkdownSource>,
    history_id: String,
) -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let mut file = Document::new(document.into());
        file.layout = layout;
        file.source_markdown = source_markdown;
        let write = |path: &Path| {
            let history = window.state::<history::History>().packed(&history_id, path);
            write_with_history(path, &file, history)
        };
        let previous = previous_path.as_deref().map(Path::new);
        if let Some(path) =
            previous.filter(|p| matches!(extension(p).as_str(), "fluffymind" | "yaml" | "yml"))
        {
            let seen = window.state::<SeenFiles>();
            let overwrite = !seen.changed(window.label(), path)
                || match ask_about_change(&window, path) {
                    MessageDialogResult::Custom(choice) if choice == SAVE_AS => false,
                    MessageDialogResult::Custom(choice) if choice == OVERWRITE => true,
                    _ => return Ok(None),
                };
            if overwrite {
                write(path)?;
                seen.remember(window.label(), path);
                return Ok(previous_path);
            }
        }
        let stem = previous
            .and_then(Path::file_stem)
            .and_then(|s| s.to_str())
            .unwrap_or("제목 없음");
        let name = format!("{}.fluffymind", stem.trim_end_matches(".mindmap"));
        let mut dialog = window
            .dialog()
            .file()
            .set_parent(&window)
            .set_title("마인드맵 저장")
            .add_filter("fluffy-mind 문서", &["fluffymind", "yaml", "yml"])
            .set_file_name(name);
        if let Some(dir) = previous.and_then(Path::parent) {
            dialog = dialog.set_directory(dir);
        }
        let Some(selected) = dialog.blocking_save_file() else {
            return Ok(None);
        };
        let path = selected.into_path().map_err(|error| error.to_string())?;
        write(&path)?;
        let path = path.canonicalize().unwrap_or(path);
        window.state::<SeenFiles>().remember(window.label(), &path);
        Ok(Some(path.to_string_lossy().into_owned()))
    })
    .await
    .map_err(|error| error.to_string())?
}

/// Writes a copy to give away: no history and no imported Markdown, which both hold what was deleted from the map.
fn write_share_copy(
    path: &Path,
    current: Option<&Path>,
    document: DocumentData,
    layout: Option<CanvasLayout>,
) -> Result<(), String> {
    let same = |current: &Path| path.canonicalize().ok() == current.canonicalize().ok();
    if path.exists() && current.is_some_and(same) {
        return Err("지금 편집 중인 파일입니다. 다른 이름을 고르세요.".into());
    }
    let mut file = Document::new(document.into());
    file.layout = layout;
    write_with_history(path, &file, None)
}

/// False when the user cancels. The window stays with the file it has open.
#[tauri::command]
pub async fn save_share_copy(
    window: WebviewWindow,
    document: DocumentData,
    current_path: Option<String>,
    layout: Option<CanvasLayout>,
) -> Result<bool, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let current = current_path.as_deref().map(Path::new);
        let stem = current
            .and_then(Path::file_stem)
            .and_then(|stem| stem.to_str())
            .unwrap_or("제목 없음");
        let mut dialog = window
            .dialog()
            .file()
            .set_parent(&window)
            .set_title("공유용 사본 저장")
            .add_filter("fluffy-mind 문서", &["fluffymind", "yaml", "yml"])
            .set_file_name(format!("{stem} 사본.fluffymind"));
        if let Some(directory) = current.and_then(Path::parent) {
            dialog = dialog.set_directory(directory);
        }
        let Some(selected) = dialog.blocking_save_file() else {
            return Ok(false);
        };
        let path = selected.into_path().map_err(|error| error.to_string())?;
        write_share_copy(&path, current, document, layout).map(|()| true)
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
            .unwrap_or("마인드맵.md");
        let Some(selected) = window
            .dialog()
            .file()
            .set_parent(&window)
            .set_title("Markdown으로 내보내기")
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

/// Writes the canvas image the webview drew (base64 PNG) to a file the user picks. False when they cancel.
#[tauri::command]
pub async fn save_png(window: WebviewWindow, data: String, name: String) -> Result<bool, String> {
    use base64::Engine;
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(data)
        .map_err(|e| e.to_string())?;
    tauri::async_runtime::spawn_blocking(move || {
        let Some(selected) = window
            .dialog()
            .file()
            .set_parent(&window)
            .set_title("PNG로 내보내기")
            .add_filter("PNG 이미지", &["png"])
            .set_file_name(format!("{name}.png"))
            .blocking_save_file()
        else {
            return Ok(false);
        };
        let path = selected.into_path().map_err(|e| e.to_string())?;
        write_bytes(&path, &bytes)?;
        Ok(true)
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_share_copy_holds_only_the_map_and_never_replaces_the_open_file() {
        let folder = tempfile::tempdir().unwrap();
        let (source, copy) = (
            folder.path().join("notes.md"),
            folder.path().join("a.fluffymind"),
        );
        std::fs::write(&source, "# Plan\n\nA secret paragraph\n").unwrap();
        let open = || read_document(&source).unwrap();
        assert!(open().source_markdown.is_some());
        let data = || DocumentData::from(&open().map);

        write_share_copy(&copy, Some(&source), data(), None).unwrap();
        let text = std::fs::read_to_string(&copy).unwrap();
        assert!(text.contains("Plan"));
        assert!(!text.contains("secret") && !text.contains("fluffy-history"));
        assert!(write_share_copy(&copy, Some(&copy), data(), None).is_err());
        assert_eq!(std::fs::read_to_string(&copy).unwrap(), text);
    }
}
