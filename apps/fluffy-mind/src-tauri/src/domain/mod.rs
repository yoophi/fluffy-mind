use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};

const VERSION: u8 = 1;
const MAX_NODES: usize = 1000;
const MAX_DEPTH: usize = 64;
const MAX_TITLE_LENGTH: usize = 160;

#[derive(Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MindMap {
    #[serde(skip, default = "map_version")]
    pub version: u8,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    pub root_id: String,
    pub nodes: Vec<Node>,
}

#[derive(schemars::JsonSchema, Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum BranchSide {
    Left,
    Right,
}

#[derive(schemars::JsonSchema, Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum TaskStatus {
    Todo,
    Doing,
    Blocked,
    Done,
}

#[derive(Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Node {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub root_position: Option<RootPosition>,
    pub id: String,
    pub parent_id: Option<String>,
    pub title: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub status: Option<TaskStatus>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub note: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub color: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub font_size: Option<u8>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub photo: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub side: Option<BranchSide>,
}

#[derive(schemars::JsonSchema, Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct RootPosition {
    pub x: i32,
    pub y: i32,
}

fn map_version() -> u8 {
    VERSION
}

pub fn validate_document_title(title: &str) -> Result<(), &'static str> {
    if title.trim().is_empty()
        || title.chars().count() > MAX_TITLE_LENGTH
        || title
            .chars()
            .any(|c| c.is_control() || matches!(c, '\u{2028}' | '\u{2029}'))
    {
        return Err("Document title must be a single line of 1–160 characters.");
    }
    Ok(())
}

impl MindMap {
    pub fn validate(&self) -> Result<(), &'static str> {
        if self.version != VERSION {
            return Err("Unsupported document version.");
        }
        if let Some(title) = &self.title {
            validate_document_title(title)?;
        }
        if self.nodes.is_empty() || self.nodes.len() > MAX_NODES {
            return Err("A document must contain between 1 and 1,000 nodes.");
        }

        let mut ids = HashSet::new();
        let roots: HashSet<&str> = self
            .nodes
            .iter()
            .filter(|n| n.parent_id.is_none())
            .map(|n| n.id.as_str())
            .collect();
        let mut children = HashMap::<&str, Vec<&str>>::new();

        for node in &self.nodes {
            let id = node.id.as_str();
            if id.trim().is_empty() || id.len() > 128 || !ids.insert(id) {
                return Err("The document contains an invalid or duplicate node ID.");
            }
            if node.title.trim().is_empty() || node.title.chars().count() > MAX_TITLE_LENGTH {
                return Err("Every node needs a title of at most 160 characters.");
            }
            if node
                .font_size
                .is_some_and(|size| !(12..=48).contains(&size))
            {
                return Err("Node title size must be between 12 and 48 pixels.");
            }
            if let Some(photo) = &node.photo {
                let jpeg = photo.strip_prefix("data:image/jpeg;base64,").unwrap_or("");
                if !jpeg.starts_with("/9j/")
                    || !jpeg
                        .bytes()
                        .all(|c| c.is_ascii_alphanumeric() || b"+/=".contains(&c))
                {
                    return Err("Node photo must be an embedded JPEG.");
                }
            }
            if let Some(color) = &node.color {
                if !color
                    .strip_prefix('#')
                    .is_some_and(|hex| hex.len() == 6 && hex.bytes().all(|c| c.is_ascii_hexdigit()))
                {
                    return Err("Node color must be a six-digit hex color (#RRGGBB).");
                }
            }
            if node.side.is_some()
                && !node
                    .parent_id
                    .as_deref()
                    .is_some_and(|parent| roots.contains(parent))
            {
                return Err("Only a branch attached to the root can have a side.");
            }
            if let Some(parent) = node.parent_id.as_deref() {
                if node.root_position.is_some() {
                    return Err("Only a root can have a canvas position.");
                }
                children.entry(parent).or_default().push(id);
            } else if id != self.root_id && node.root_position.is_none() {
                return Err("An additional root needs a canvas position.");
            }
        }

        if !roots.contains(self.root_id.as_str()) {
            return Err("The document root is missing.");
        }

        let mut stack: Vec<_> = roots.into_iter().map(|id| (id, 0)).collect();
        let mut reachable = 0;
        while let Some((id, depth)) = stack.pop() {
            if depth > MAX_DEPTH {
                return Err("The document exceeds the maximum depth of 64.");
            }
            reachable += 1;
            if let Some(descendants) = children.get(id) {
                stack.extend(descendants.iter().map(|child| (*child, depth + 1)));
            }
        }

        if reachable != self.nodes.len() {
            return Err("The document contains disconnected nodes or a cycle.");
        }
        Ok(())
    }

    /// Moves a subtree under `parent_id`, before the sibling `before_id` or last.
    pub fn move_node(
        &mut self,
        id: &str,
        parent_id: String,
        before_id: Option<String>,
        side: Option<BranchSide>,
    ) -> Result<(), &'static str> {
        let index = self
            .nodes
            .iter()
            .position(|n| n.id == id)
            .ok_or("Unknown node ID.")?;
        let is_sibling = |n: &Node| {
            Some(n.id.as_str()) == before_id.as_deref()
                && n.id != id
                && n.parent_id.as_deref() == Some(parent_id.as_str())
        };
        if before_id.is_some() && !self.nodes.iter().any(is_sibling) {
            return Err("beforeId must identify a sibling under the destination parent.");
        }
        if self.nodes[index].parent_id.is_none() {
            return Err("A root cannot be moved under another node.");
        }
        let mut node = self.nodes.remove(index);
        let at = self
            .nodes
            .iter()
            .position(is_sibling)
            .unwrap_or(self.nodes.len());
        // Only root branches have a side; one that stays on the root keeps it unless a new side is given.
        let under_root = self
            .nodes
            .iter()
            .any(|n| n.id == parent_id && n.parent_id.is_none());
        let was_root_branch = self
            .nodes
            .iter()
            .any(|n| Some(&n.id) == node.parent_id.as_ref() && n.parent_id.is_none());
        node.side = if !under_root {
            None
        } else if side.is_some() {
            side
        } else if was_root_branch {
            node.side
        } else {
            None
        };
        node.parent_id = Some(parent_id);
        self.nodes.insert(at, node);
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn node(id: &str, parent: Option<&str>, side: Option<BranchSide>) -> Node {
        Node {
            id: id.into(),
            parent_id: parent.map(Into::into),
            title: id.into(),
            note: None,
            color: None,
            font_size: None,
            photo: None,
            root_position: None,
            status: None,
            side,
        }
    }

    fn map() -> MindMap {
        MindMap {
            version: VERSION,
            title: None,
            root_id: "root".into(),
            nodes: vec![
                node("root", None, None),
                node("a", Some("root"), Some(BranchSide::Left)),
                node("b", Some("root"), Some(BranchSide::Left)),
                node("c", Some("root"), None),
            ],
        }
    }

    #[test]
    fn document_title_is_optional_and_single_line() {
        let mut map = map();
        map.validate().unwrap();
        map.title = Some("📝".repeat(160));
        map.validate().unwrap();
        for title in ["", "   ", "a\nb", "a\0b", "a\u{2028}b", &"가".repeat(161)] {
            map.title = Some(title.into());
            assert!(map.validate().is_err());
        }
    }

    #[test]
    fn reordering_a_root_branch_keeps_its_side() {
        let mut map = map();
        map.move_node("b", "root".into(), Some("a".into()), None)
            .unwrap();
        assert_eq!(
            map.nodes.iter().map(|n| n.id.as_str()).collect::<Vec<_>>(),
            ["root", "b", "a", "c"]
        );
        assert_eq!(map.nodes[1].side, Some(BranchSide::Left));
        map.validate().unwrap();
    }

    #[test]
    fn side_is_set_on_the_root_and_cleared_below_it() {
        let mut map = map();
        map.move_node("c", "root".into(), None, Some(BranchSide::Left))
            .unwrap();
        assert_eq!(map.nodes.last().unwrap().side, Some(BranchSide::Left));
        map.move_node("a", "c".into(), None, None).unwrap();
        assert_eq!(map.nodes.iter().find(|n| n.id == "a").unwrap().side, None);
        map.validate().unwrap();
    }

    #[test]
    fn rejects_unknown_nodes_and_foreign_siblings() {
        let mut map = map();
        assert!(map.move_node("x", "root".into(), None, None).is_err());
        assert!(map
            .move_node("a", "c".into(), Some("b".into()), None)
            .is_err());
        assert!(map
            .move_node("a", "root".into(), Some("a".into()), None)
            .is_err());
        assert_eq!(map, self::map());
    }
}
