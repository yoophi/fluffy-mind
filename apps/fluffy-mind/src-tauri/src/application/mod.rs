mod document_data;
pub use document_data::DocumentData;

use crate::domain::MindMap;
use serde::{Deserialize, Serialize};

#[derive(Serialize, Deserialize, Debug, PartialEq)]
pub struct MarkdownSource {
    pub filename: String,
    pub text: String,
}

#[derive(Serialize, Deserialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Document {
    pub format: String,
    pub schema_version: u32,
    pub map: MindMap,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub layout: Option<CanvasLayout>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub source_markdown: Option<MarkdownSource>,
}

#[derive(Serialize, Deserialize, Debug, PartialEq)]
pub struct CanvasLayout {
    pub engine: String,
    // Ignore malformed hints at rendering time; they must never prevent opening the tree.
    #[serde(default)]
    pub boxes: serde_json::Value,
    #[serde(default)]
    pub viewport: serde_json::Value,
}

impl Document {
    pub fn new(map: MindMap) -> Self {
        Self {
            format: "fluffy-mind".into(),
            schema_version: 2,
            map,
            layout: None,
            source_markdown: None,
        }
    }
    pub fn validate(&self) -> Result<(), String> {
        if self.format != "fluffy-mind" || self.schema_version != 2 {
            return Err("Unsupported fluffy-mind document format or schema version.".into());
        }
        self.map.validate().map_err(String::from)
    }
}
