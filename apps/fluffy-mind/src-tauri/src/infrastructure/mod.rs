pub mod file_history;
mod markdown;

use crate::application::{Document, DocumentData};
use std::{
    fs::File,
    io::{Read, Write},
    path::Path,
};

const MAX_DOCUMENT_BYTES: usize = 4 * 1024 * 1024;

pub fn extension(path: &Path) -> String {
    path.extension()
        .and_then(|s| s.to_str())
        .unwrap_or_default()
        .to_ascii_lowercase()
}

pub fn read_document(path: &Path) -> Result<Document, String> {
    let mut text = String::new();
    let carries = file_history::carries(path);
    let limit = MAX_DOCUMENT_BYTES as u64 + if carries { file_history::MAX_ENTRY } else { 0 };
    File::open(path)
        .and_then(|f| f.take(limit + 1).read_to_string(&mut text))
        .map_err(|e| e.to_string())?;
    if carries {
        text = file_history::split(text).0;
    }
    if text.len() > MAX_DOCUMENT_BYTES {
        return Err("Document exceeds 4 MiB.".into());
    }
    let document = match extension(path).as_str() {
        "json" => Document::new(
            serde_json::from_str::<DocumentData>(&text)
                .map_err(|e| e.to_string())?
                .into(),
        ),
        "md" | "markdown" => markdown::import(path, text)?,
        "fluffymind" | "yaml" | "yml" => {
            let mut options = serde_saphyr::Options::default();
            options.reject_unsupported_tags = true;
            options.reject_tagged_field_names = true;
            options
                .budget
                .get_or_insert_with(Default::default)
                .max_aliases = 0;
            serde_saphyr::from_str_with_options(&text, options).map_err(|e| e.to_string())?
        }
        _ => return Err("Choose a fluffy-mind, YAML, Markdown or legacy JSON file.".into()),
    };
    document.validate()?;
    Ok(document)
}

/// `history` is what `file_history::pack` made of the earlier versions.
pub fn write_with_history(
    path: &Path,
    document: &Document,
    history: Option<String>,
) -> Result<(), String> {
    document.validate()?;
    if !matches!(extension(path).as_str(), "fluffymind" | "yaml" | "yml") {
        return Err("Choose a .fluffymind, .yaml or .yml filename.".into());
    }
    let text = serde_saphyr::to_string(document).map_err(|e| e.to_string())?;
    match history {
        Some(history) if text.len() <= MAX_DOCUMENT_BYTES => {
            write_bytes(path, file_history::attach(&text, &history).as_bytes())
        }
        _ => write_text(path, &text),
    }
}

pub fn write_text(path: &Path, text: &str) -> Result<(), String> {
    if text.len() > MAX_DOCUMENT_BYTES {
        return Err("Document exceeds 4 MiB.".into());
    }
    write_bytes(path, text.as_bytes())
}

pub fn write_bytes(path: &Path, bytes: &[u8]) -> Result<(), String> {
    let parent = path.parent().ok_or("Missing parent directory.")?;
    let mut tmp = tempfile::NamedTempFile::new_in(parent).map_err(|e| e.to_string())?;
    tmp.write_all(bytes)
        .and_then(|_| tmp.as_file().sync_all())
        .map_err(|e| e.to_string())?;
    tmp.persist(path).map_err(|e| e.to_string())?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    const JSON: &str =
        r#"{"version":1,"rootId":"a","nodes":[{"id":"a","title":"안녕\nhello","parentId":null}]}"#;

    fn write_document(path: &Path, document: &Document) -> Result<(), String> {
        write_with_history(path, document, None)
    }

    #[test]
    fn a_saved_history_is_not_part_of_the_document() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("a.fluffymind");
        std::fs::write(&path, "format: fluffy-mind\nschemaVersion: 2\nmap:\n  rootId: a\n  nodes: [{ id: a, parentId: null, title: hello }]\n").unwrap();
        let document = read_document(&path).unwrap();
        // more history than the document itself may have
        let history = "A".repeat(MAX_DOCUMENT_BYTES + 4);
        write_with_history(&path, &document, Some(history.clone())).unwrap();
        assert_eq!(read_document(&path).unwrap(), document);
        let text = std::fs::read_to_string(&path).unwrap();
        assert_eq!(file_history::split(text).1, Some(history));
    }

    #[test]
    fn document_title_round_trips_through_editor_and_yaml_independently_of_topics() {
        let dir = tempfile::tempdir().unwrap();
        let yaml = dir.path().join("map.yaml");
        let mut data: serde_json::Value = serde_json::from_str(JSON).unwrap();
        data["title"] = "출시 계획 📝".into();
        let input: DocumentData = serde_json::from_value(data).unwrap();
        write_document(&yaml, &Document::new(input.into())).unwrap();
        let mut reopened = read_document(&yaml).unwrap();
        let output = serde_json::to_value(DocumentData::from(&reopened.map)).unwrap();
        assert_eq!(output["title"], "출시 계획 📝");
        assert_eq!(output["nodes"][0]["title"], "안녕\nhello");
        reopened.map.title = None;
        write_document(&yaml, &reopened).unwrap();
        let untitled = read_document(&yaml).unwrap();
        let output = serde_json::to_value(DocumentData::from(&untitled.map)).unwrap();
        assert!(output.get("title").is_none());
    }

    #[test]
    fn fluffymind_files_hold_the_same_yaml_document() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("map.fluffymind");
        let doc = read_document(&{
            let old = dir.path().join("map.json");
            fs::write(&old, JSON).unwrap();
            old
        })
        .unwrap();
        write_document(&path, &doc).unwrap();
        assert_eq!(read_document(&path).unwrap(), doc);
        assert_eq!(
            read_document(&path).unwrap(),
            serde_saphyr::from_str(&fs::read_to_string(&path).unwrap()).unwrap()
        );
    }

    #[test]
    fn legacy_migration_preserves_tree_and_original_file() {
        let dir = tempfile::tempdir().unwrap();
        let old = dir.path().join("map.json");
        let new = dir.path().join("map.mindmap.yaml");
        fs::write(&old, JSON).unwrap();
        let mut doc = read_document(&old).unwrap();
        write_document(&new, &doc).unwrap();
        assert_eq!(read_document(&new).unwrap(), doc);
        assert_eq!(fs::read_to_string(old).unwrap(), JSON);
        let saved = fs::read(&new).unwrap();
        doc.map.nodes[0].parent_id = Some("a".into());
        assert!(write_document(&new, &doc).is_err());
        assert_eq!(fs::read(&new).unwrap(), saved);
    }

    #[test]
    fn positioned_trees_round_trip_and_unanchored_extra_roots_are_rejected() {
        let dir = tempfile::tempdir().unwrap();
        let json = dir.path().join("canvas.json");
        let yaml = dir.path().join("canvas.yaml");
        fs::write(&json, r#"{"version":1,"rootId":"a","nodes":[{"id":"a","title":"First"},{"id":"b","title":"Second","rootPosition":{"x":-130,"y":200}},{"id":"c","parentId":"b","side":"left","title":"Child"}]}"#).unwrap();
        let mut doc = read_document(&json).unwrap();
        write_document(&yaml, &doc).unwrap();
        assert_eq!(read_document(&yaml).unwrap(), doc);
        doc.map.nodes[1].root_position = None;
        assert!(doc.validate().is_err());
    }

    #[test]
    fn embedded_photo_survives_save_and_external_image_urls_are_rejected() {
        let dir = tempfile::tempdir().unwrap();
        let json = dir.path().join("map.json");
        let yaml = dir.path().join("map.yaml");
        fs::write(&json, JSON).unwrap();
        let mut doc = read_document(&json).unwrap();
        assert_eq!(doc.map.nodes[0].photo, None);
        doc.map.nodes[0].photo = Some("data:image/jpeg;base64,/9j/2Q==".into());
        write_document(&yaml, &doc).unwrap();
        assert_eq!(read_document(&yaml).unwrap(), doc);
        doc.map.nodes[0].photo = Some("https://example.org/photo.jpg".into());
        assert!(write_document(&yaml, &doc).is_err());
    }

    #[test]
    fn title_size_round_trips_and_invalid_sizes_are_rejected() {
        let dir = tempfile::tempdir().unwrap();
        let json = dir.path().join("old.json");
        let yaml = dir.path().join("resized.yaml");
        fs::write(&json, JSON).unwrap();
        let mut doc = read_document(&json).unwrap();
        assert_eq!(doc.map.nodes[0].font_size, None);
        for size in [Some(12), Some(48), None] {
            doc.map.nodes[0].font_size = size;
            write_document(&yaml, &doc).unwrap();
            assert_eq!(read_document(&yaml).unwrap().map.nodes[0].font_size, size);
        }
        for size in [11, 49] {
            doc.map.nodes[0].font_size = Some(size);
            assert!(write_document(&yaml, &doc).is_err());
        }
    }

    #[test]
    fn markdown_survives_yaml_and_map_edits_byte_for_byte() {
        let dir = tempfile::tempdir().unwrap();
        let md = dir.path().join("notes.md");
        let yaml = dir.path().join("map.yaml");
        for ending in ["", "\n", "\n\n", "\r\n"] {
            let input = format!("\u{feff}# 한글 🐇\r\n\r\n- one  \n  - two\n\n\tcode\n\n```\n# not a heading\n```\n\n| a | b |\n|---|---|\n| x | y |{ending}");
            fs::write(&md, &input).unwrap();
            let mut doc = read_document(&md).unwrap();
            assert_eq!(doc.map.nodes.len(), 3);
            assert_eq!(
                doc.map.nodes[2].parent_id.as_ref(),
                Some(&doc.map.nodes[1].id)
            );
            doc.map.nodes[0].title = "edited".into();
            write_document(&yaml, &doc).unwrap();
            let reopened = read_document(&yaml).unwrap();
            assert_eq!(
                reopened.source_markdown.unwrap().text.as_bytes(),
                input.as_bytes()
            );
        }
    }

    #[test]
    fn node_notes_and_task_status_survive_yaml_and_editor_transfer() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("notes.mindmap.yaml");
        let mut doc = Document::new(serde_json::from_str::<DocumentData>(JSON).unwrap().into());
        let note = "## 회의 기록\n\n- [x] 수정 완료\n\n```ts\nconst x = 1;\n```";
        assert_eq!(doc.map.nodes[0].status, None);
        doc.map.nodes[0].status = Some(crate::domain::TaskStatus::Blocked);
        doc.map.nodes[0].note = Some(note.into());
        write_document(&path, &doc).unwrap();
        let loaded = read_document(&path).unwrap();
        let transfer = serde_json::to_value(DocumentData::from(&loaded.map)).unwrap();
        assert_eq!(transfer["nodes"][0]["note"], note);
        assert_eq!(transfer["nodes"][0]["status"], "blocked");
        let reopened = Document::new(
            serde_json::from_value::<DocumentData>(transfer)
                .unwrap()
                .into(),
        );
        assert_eq!(reopened.map, doc.map);
    }

    #[test]
    fn plain_markdown_preserves_whitespace_and_final_newlines() {
        let dir = tempfile::tempdir().unwrap();
        let md = dir.path().join("source.md");
        let yaml = dir.path().join("map.yaml");
        for content in [
            "# title",
            "# title\n",
            "# title\n\n\n",
            "# title\n\nbody  \nnext\n\tcode\n",
            "\u{feff}# title",
            "# title\n\nbody\u{0085}next\u{2028}last",
        ] {
            std::fs::write(&md, content).unwrap();
            write_document(&yaml, &read_document(&md).unwrap()).unwrap();
            let restored = read_document(&yaml).unwrap().source_markdown.unwrap();
            assert_eq!(restored.text, content);
        }
    }

    #[test]
    fn malformed_or_unsupported_yaml_is_rejected() {
        let dir = tempfile::tempdir().unwrap();
        let p = dir.path().join("bad.yaml");
        let base="format: fluffy-mind\nschemaVersion: 2\nmap:\n  rootId: a\n  nodes: [{ id: a, parentId: null, title: hello }]\n";
        for text in [
            base.replace("schemaVersion: 2", "schemaVersion: 3"),
            base.replace("hello", "!custom hello"),
            base.replace("rootId: a", "rootId: &id a")
                .replace("id: a,", "id: *id,"),
            base.replace("title: hello", "title: hello, title: world"),
        ] {
            fs::write(&p, text).unwrap();
            assert!(read_document(&p).is_err());
        }
    }
}

#[cfg(test)]
mod layout_file_tests {
    use super::*;
    #[test]
    fn yaml_layout_is_optional_and_round_trips_without_colors() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("layout.mindmap.yaml");
        std::fs::write(&path, "format: fluffy-mind\nschemaVersion: 2\nmap:\n  rootId: r\n  nodes: [{id: r, title: root, parentId: null}]\nlayout:\n  engine: branch-underline-v1\n  boxes: {r: {x: 0, y: 0, width: 121, height: 49}}\n  viewport: {centerX: -10.5, centerY: 42, zoom: 0.8}\n").unwrap();
        let original = read_document(&path).unwrap();
        write_with_history(&path, &original, None).unwrap();
        assert_eq!(read_document(&path).unwrap(), original);
        assert!(!std::fs::read_to_string(path)
            .unwrap()
            .contains("branchColors"));
    }
}

/// The Agentic Workbench server binary: explicit path, next to this app, the vendored dev build, then the installed app.
pub fn server_executable() -> std::path::PathBuf {
    let discovered = workbench_desktop_client::discover_server_executable(
        &Path::new(env!("CARGO_MANIFEST_DIR")).join("../../../vendor/agentic-workspace/target"),
    );
    if discovered.is_file() || std::env::var_os("AW_WORKBENCH_SERVER_PATH").is_some() {
        return discovered;
    }
    let installed =
        Path::new("/Applications/Agentic Workbench.app/Contents/MacOS/agentic-workbench-server");
    if installed.is_file() {
        installed.into()
    } else {
        discovered
    }
}
