//! What each window last read from or wrote to its file, so that saving notices a change made elsewhere.

use std::{
    collections::HashMap,
    fs,
    hash::{DefaultHasher, Hash, Hasher},
    path::{Path, PathBuf},
    sync::Mutex,
};
use tauri::WebviewWindow;

#[derive(Default)]
pub struct SeenFiles(Mutex<HashMap<(String, PathBuf), u64>>);

fn digest(path: &Path) -> Option<u64> {
    let mut hasher = DefaultHasher::new();
    fs::read(path).ok()?.hash(&mut hasher);
    Some(hasher.finish())
}

impl SeenFiles {
    /// Call before reading a file, so a change made while it is read is still noticed.
    pub fn remember(&self, window: &str, path: &Path) {
        if let Some(digest) = digest(path) {
            let key = (window.to_owned(), path.to_owned());
            self.0.lock().unwrap().insert(key, digest);
        }
    }

    /// Whether saving would replace something this window has not seen. A missing file is replaced by nothing.
    pub fn changed(&self, window: &str, path: &Path) -> bool {
        let key = (window.to_owned(), path.to_owned());
        digest(path).is_some_and(|now| self.0.lock().unwrap().get(&key) != Some(&now))
    }

    pub fn forget(&self, window: &str) {
        self.0
            .lock()
            .unwrap()
            .retain(|(label, _), _| label != window);
    }
}

/// A draft continues the file as it is now: drafts of a file that changed since are opened without a path.
#[tauri::command]
pub fn remember_file(window: WebviewWindow, files: tauri::State<SeenFiles>, path: PathBuf) {
    files.remember(window.label(), &path);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_save_in_one_window_is_a_change_for_the_other() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("map.fluffymind");
        let files = SeenFiles::default();
        assert!(!files.changed("a", &path), "nothing to replace");
        fs::write(&path, "1").unwrap();
        assert!(files.changed("a", &path), "never read by this window");
        files.remember("a", &path);
        files.remember("b", &path);
        fs::write(&path, "2").unwrap();
        files.remember("a", &path);
        assert!(!files.changed("a", &path));
        assert!(files.changed("b", &path));
        files.forget("a");
        assert!(files.changed("a", &path));
    }
}
