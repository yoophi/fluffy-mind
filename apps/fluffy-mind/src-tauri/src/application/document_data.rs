use crate::domain::{BranchSide, MindMap, Node, TaskStatus};
use serde::{Deserialize, Serialize};

#[derive(Deserialize, Serialize, schemars::JsonSchema)]
#[serde(rename_all = "camelCase")]
pub struct DocumentData {
    /// Document format version. Use 1.
    version: u8,
    /// Optional single-line document title (1–160 characters). Defaults to the primary root's title.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    title: Option<String>,
    /// ID of the root node.
    root_id: String,
    /// Between 1 and 1,000 nodes in sibling display order. Maximum depth is 64.
    nodes: Vec<NodeData>,
}

#[derive(Deserialize, Serialize, schemars::JsonSchema)]
#[serde(rename_all = "camelCase")]
struct NodeData {
    id: String,
    /// Parent node ID. Omit or use null for a root.
    parent_id: Option<String>,
    /// Nonempty topic title, up to 160 characters.
    title: String,
    /// Omit for an ordinary topic.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    status: Option<TaskStatus>,
    /// Optional Markdown note attached to this topic.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    note: Option<String>,
    /// Optional title color in #RRGGBB format.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    color: Option<String>,
    /// Optional title size in pixels (12 through 48).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    font_size: Option<u8>,
    /// Embedded JPEG thumbnail as a data URL.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    photo: Option<String>,
    /// World coordinates of a root. Required for additional trees on the canvas.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    root_position: Option<crate::domain::RootPosition>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    /// Optional canvas side for a direct child of the root. Defaults to right.
    side: Option<SideData>,
}

#[derive(Deserialize, Serialize, schemars::JsonSchema)]
#[serde(rename_all = "lowercase")]
enum SideData {
    Left,
    Right,
}

impl From<DocumentData> for MindMap {
    fn from(data: DocumentData) -> Self {
        Self {
            version: data.version,
            title: data.title,
            root_id: data.root_id,
            nodes: data
                .nodes
                .into_iter()
                .map(|node| Node {
                    status: node.status,
                    id: node.id,
                    parent_id: node.parent_id,
                    title: node.title,
                    note: node.note,
                    font_size: node.font_size,
                    root_position: node.root_position,
                    photo: node.photo,
                    color: node.color,
                    side: node.side.map(|side| match side {
                        SideData::Left => BranchSide::Left,
                        SideData::Right => BranchSide::Right,
                    }),
                })
                .collect(),
        }
    }
}

impl From<&MindMap> for DocumentData {
    fn from(document: &MindMap) -> Self {
        Self {
            version: document.version,
            title: document.title.clone(),
            root_id: document.root_id.clone(),
            nodes: document
                .nodes
                .iter()
                .map(|node| NodeData {
                    status: node.status,
                    id: node.id.clone(),
                    parent_id: node.parent_id.clone(),
                    title: node.title.clone(),
                    note: node.note.clone(),
                    font_size: node.font_size,
                    root_position: node.root_position,
                    photo: node.photo.clone(),
                    color: node.color.clone(),
                    side: node.side.map(|side| match side {
                        BranchSide::Left => SideData::Left,
                        BranchSide::Right => SideData::Right,
                    }),
                })
                .collect(),
        }
    }
}
