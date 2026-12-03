use std::{
    collections::HashMap,
    net::{SocketAddr, TcpListener},
    sync::{
        atomic::{AtomicU64, Ordering},
        Mutex,
    },
};

use rmcp::{
    handler::server::wrapper::{Json, Parameters},
    model::{CallToolResult, ContentBlock},
    tool, tool_handler, tool_router,
    transport::streamable_http_server::{
        session::local::LocalSessionManager, StreamableHttpServerConfig, StreamableHttpService,
    },
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Manager, WebviewWindow, WebviewWindowBuilder};
use tauri::{Emitter, EventTarget};
use tokio::sync::oneshot;

use crate::{domain::MindMap, infrastructure::DocumentData};

const DEFAULT_ADDR: &str = if cfg!(dev) {
    "127.0.0.1:7442"
} else {
    "127.0.0.1:7441"
};

#[derive(Default, Deserialize, Serialize, schemars::JsonSchema)]
#[serde(rename_all = "snake_case")]
enum CanvasView {
    #[default]
    MindMap,
    NodeGraph,
}

#[derive(Deserialize, schemars::JsonSchema)]
struct CreateMap {
    #[serde(flatten)]
    document: DocumentData,
    /// Initial canvas view for the new window. Defaults to mind_map.
    #[serde(default)]
    view: CanvasView,
}

#[derive(Serialize)]
pub struct InitialMap {
    document: DocumentData,
    view: CanvasView,
}

#[derive(Default)]
pub struct InitialMaps {
    next_id: AtomicU64,
    replies: Mutex<HashMap<(String, u64), oneshot::Sender<Result<Value, String>>>>,
    documents: Mutex<HashMap<String, InitialMap>>,
}

impl InitialMaps {
    pub fn take(&self, window: &str) -> Option<InitialMap> {
        self.documents.lock().unwrap().remove(window)
    }
}

#[tauri::command]
pub fn take_initial_mind_map(window: WebviewWindow) -> Option<InitialMap> {
    window.state::<InitialMaps>().take(window.label())
}

#[tauri::command]
pub fn finish_editor_request(window: WebviewWindow, id: u64, result: Value, error: Option<String>) {
    let state = window.state::<InitialMaps>();
    if let Some(reply) = state
        .replies
        .lock()
        .unwrap()
        .remove(&(window.label().to_owned(), id))
    {
        let _ = reply.send(error.map_or(Ok(result), Err));
    };
}

#[derive(Deserialize, schemars::JsonSchema)]
#[serde(rename_all = "camelCase")]
struct WindowId {
    window_id: String,
}

#[derive(Deserialize, schemars::JsonSchema)]
#[serde(rename_all = "camelCase")]
struct UpdateMap {
    window_id: String,
    /// Revision returned by get_mind_map.
    revision: String,
    document: DocumentData,
}

#[derive(Deserialize, schemars::JsonSchema)]
#[serde(rename_all = "camelCase")]
struct EditNode {
    window_id: String,
    revision: String,
    node_id: String,
    operation: NodeEdit,
}

#[derive(Deserialize, schemars::JsonSchema)]
#[serde(
    tag = "type",
    rename_all = "snake_case",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
enum NodeEdit {
    Add {
        parent_id: String,
        title: String,
    },
    Rename {
        title: String,
    },
    SetNote {
        note: Option<String>,
    },
    SetColor {
        color: Option<String>,
    },
    Move {
        parent_id: String,
        before_id: Option<String>,
        side: Option<crate::domain::BranchSide>,
    },
}

fn failure(message: impl ToString) -> CallToolResult {
    CallToolResult::error(vec![ContentBlock::text(message.to_string())])
}

impl FluffyMindServer {
    async fn editor(&self, label: &str, update: Value) -> Result<Json<Snapshot>, CallToolResult> {
        if self.app.get_webview_window(label).is_none() {
            return Err(failure("Unknown window ID."));
        }
        let state = self.app.state::<InitialMaps>();
        let id = state.next_id.fetch_add(1, Ordering::Relaxed);
        let (send, recv) = oneshot::channel();
        let key = (label.to_owned(), id);
        state.replies.lock().unwrap().insert(key.clone(), send);
        let expires = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_millis() as u64
            + 5000;
        let sent = self.app.emit_to(
            EventTarget::window(label),
            "mcp-editor",
            json!({"id": id, "expires": expires, "update": update}),
        );
        let result = match sent {
            Ok(()) => match tokio::time::timeout(Duration::from_secs(5), recv).await {
                Ok(Ok(reply)) => reply
                    .map_err(failure)
                    .and_then(|value| serde_json::from_value(value).map(Json).map_err(failure)),
                _ => Err(failure(
                    "Editor did not respond. Read the window again before retrying.",
                )),
            },
            Err(error) => Err(failure(error)),
        };
        state.replies.lock().unwrap().remove(&key);
        result
    }

    async fn update(
        &self,
        label: &str,
        revision: &str,
        map: MindMap,
    ) -> Result<Json<Snapshot>, CallToolResult> {
        map.validate().map_err(failure)?;
        self.editor(
            label,
            json!({"revision": revision, "document": DocumentData::from(&map)}),
        )
        .await
    }
}

#[derive(Serialize, Deserialize, schemars::JsonSchema)]
struct Snapshot {
    revision: String,
    document: DocumentData,
}

#[derive(Serialize, schemars::JsonSchema)]
#[serde(rename_all = "camelCase")]
struct WindowList {
    window_ids: Vec<String>,
}

struct FluffyMindServer {
    app: AppHandle,
}

#[derive(Serialize, schemars::JsonSchema)]
#[serde(rename_all = "camelCase")]
struct CreatedMap {
    window_id: String,
    node_count: usize,
}

#[tool_handler(
    name = "fluffy-mind",
    instructions = "Call get_instructions for the editor guide. Use create_mind_map to display a new editable document in fluffy-mind."
)]
impl rmcp::ServerHandler for FluffyMindServer {}

#[tool_router]
impl FluffyMindServer {
    #[tool(description = "List the IDs of open editor windows.")]
    async fn list_mind_maps(&self) -> Json<WindowList> {
        let mut ids: Vec<_> = self.app.webview_windows().into_keys().collect();
        ids.sort();
        Json(WindowList { window_ids: ids })
    }

    #[tool(description = "Read an open window's current document and revision.")]
    async fn get_mind_map(
        &self,
        Parameters(args): Parameters<WindowId>,
    ) -> Result<Json<Snapshot>, CallToolResult> {
        self.editor(&args.window_id, Value::Null).await
    }

    #[tool(
        description = "Replace a window's map at its last read revision. Returns the updated document and revision."
    )]
    async fn update_mind_map(
        &self,
        Parameters(args): Parameters<UpdateMap>,
    ) -> Result<Json<Snapshot>, CallToolResult> {
        self.update(&args.window_id, &args.revision, args.document.into())
            .await
    }

    #[tool(
        description = "Edit one node at the last read revision. Add, rename, set or clear its Markdown note or title color, or move its subtree to a parent and sibling position."
    )]
    async fn edit_node(
        &self,
        Parameters(args): Parameters<EditNode>,
    ) -> Result<Json<Snapshot>, CallToolResult> {
        let Json(current) = self.editor(&args.window_id, Value::Null).await?;
        if current.revision != args.revision {
            return Err(failure("Document changed. Read the window again."));
        }
        let mut map = MindMap::from(current.document);
        if let NodeEdit::Add { parent_id, title } = args.operation {
            map.nodes.push(crate::domain::Node {
                id: args.node_id,
                parent_id: Some(parent_id),
                title,
                side: None,
                note: None,
                color: None,
            });
        } else {
            let index = map
                .nodes
                .iter()
                .position(|n| n.id == args.node_id)
                .ok_or_else(|| failure("Unknown node ID."))?;
            match args.operation {
                NodeEdit::Rename { title } => map.nodes[index].title = title,
                NodeEdit::SetNote { note } => {
                    map.nodes[index].note = note.filter(|s| !s.trim().is_empty())
                }
                NodeEdit::SetColor { color } => map.nodes[index].color = color,
                NodeEdit::Move {
                    parent_id,
                    before_id,
                    side,
                } => {
                    let mut node = map.nodes.remove(index);
                    let at = match before_id {
                        Some(id) => map.nodes.iter().position(|n| n.id == id && n.parent_id.as_ref() == Some(&parent_id))
                            .ok_or_else(|| failure("beforeId must identify a sibling under the destination parent."))?,
                        None => map.nodes.len(),
                    };
                    node.parent_id = Some(parent_id);
                    node.side = side;
                    map.nodes.insert(at, node);
                }
                NodeEdit::Add { .. } => unreachable!(),
            }
        }
        self.update(&args.window_id, &args.revision, map).await
    }

    #[tool(description = "Read the agent guide bundled with this version of fluffy-mind.")]
    async fn get_instructions(&self) -> String {
        include_str!("../../../../../plugins/fluffy-mind/skills/fluffy-mind/SKILL.md").to_owned()
    }

    #[tool(
        description = "Create a new unsaved mind map and open it in its own editable fluffy-mind window. Choose the initial canvas with view (mind_map or node_graph). Supply a version 1 document with one root and a connected tree. Use the user's language for topic titles."
    )]
    async fn create_mind_map(
        &self,
        Parameters(args): Parameters<CreateMap>,
    ) -> Result<Json<CreatedMap>, CallToolResult> {
        let map = MindMap::from(args.document);
        map.validate()
            .map_err(|error| CallToolResult::error(vec![ContentBlock::text(error)]))?;

        let app = self.app.clone();
        tauri::async_runtime::spawn_blocking(move || open_map_window(&app, &map, args.view))
            .await
            .map_err(|error| CallToolResult::error(vec![ContentBlock::text(error.to_string())]))?
            .map(Json)
            .map_err(|error| CallToolResult::error(vec![ContentBlock::text(error.to_string())]))
    }
}

fn open_map_window(app: &AppHandle, map: &MindMap, view: CanvasView) -> tauri::Result<CreatedMap> {
    let initial = app.state::<InitialMaps>();
    let id = initial.next_id.fetch_add(1, Ordering::Relaxed);
    let window_id = format!("mind-map-{id}");
    let mut config = app.config().app.windows[0].clone();
    config.label = window_id.clone();

    initial.documents.lock().unwrap().insert(
        window_id.clone(),
        InitialMap {
            document: DocumentData::from(map),
            view,
        },
    );
    if let Err(error) =
        WebviewWindowBuilder::from_config(app, &config).and_then(|builder| builder.build())
    {
        initial.take(&window_id);
        return Err(error);
    }

    Ok(CreatedMap {
        window_id,
        node_count: map.nodes.len(),
    })
}

pub fn start(app: &AppHandle) -> Result<(), Box<dyn std::error::Error>> {
    let address: SocketAddr = std::env::var("FLUFFY_MIND_MCP_ADDR")
        .or_else(|_| std::env::var("MINDMAP_MCP_ADDR"))
        .unwrap_or_else(|_| DEFAULT_ADDR.into())
        .parse()?;
    if !address.ip().is_loopback() {
        return Err("The MCP address must use a loopback IP address.".into());
    }
    let listener = TcpListener::bind(address)?;
    listener.set_nonblocking(true)?;

    let app = app.clone();
    let config = StreamableHttpServerConfig::default()
        .with_legacy_session_mode(false)
        .with_json_response(true)
        .enforce_origin_validation()
        .with_allowed_hosts(["localhost".to_owned(), address.ip().to_string()]);
    let service = StreamableHttpService::new(
        move || Ok(FluffyMindServer { app: app.clone() }),
        LocalSessionManager::default().into(),
        config,
    );
    let router = axum::Router::new().route_service("/mcp", service);

    tauri::async_runtime::spawn(async move {
        let result = async {
            let listener = tokio::net::TcpListener::from_std(listener)?;
            axum::serve(listener, router).await
        }
        .await;
        if let Err(error) = result {
            eprintln!("fluffy-mind MCP server stopped: {error}");
        }
    });
    Ok(())
}
