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
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Manager, WebviewWindow, WebviewWindowBuilder};
use tauri::{Emitter, EventTarget};
use tokio::sync::oneshot;

use crate::{
    application::DocumentData,
    domain::{validate_document_title, MindMap, TaskStatus},
};

const DEFAULT_ADDR: &str = if cfg!(dev) {
    "127.0.0.1:7442"
} else {
    "127.0.0.1:7441"
};

/// The address the MCP server actually listens on, once it has started.
static BOUND: std::sync::OnceLock<SocketAddr> = std::sync::OnceLock::new();

/// The URL an agent session uses to reach this app's MCP server.
#[tauri::command]
pub fn mcp_url() -> Option<String> {
    BOUND.get().map(|address| format!("http://{address}/mcp"))
}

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

#[derive(Serialize)]
#[serde(untagged)]
enum EditorUpdate<'a> {
    Title {
        revision: &'a str,
        title: Option<&'a str>,
    },
    Document {
        revision: &'a str,
        document: DocumentData,
    },
    Viewport {
        mode: &'static str,
    },
    Capture {
        capture: u32,
    },
}

#[derive(Clone, Serialize)]
struct EditorRequest<'a> {
    id: u64,
    expires: u64,
    update: Option<&'a EditorUpdate<'a>>,
}

#[derive(Deserialize)]
#[serde(tag = "status", rename_all = "snake_case")]
pub enum EditorReply {
    Ok {
        snapshot: Snapshot,
        /// Base64 PNG, sent only for capture requests.
        image: Option<String>,
    },
    Error {
        message: String,
    },
}

/// Pending editor replies keyed by (window label, request ID).
type Replies = HashMap<(String, u64), oneshot::Sender<EditorReply>>;

/// MCP server state: documents waiting for new windows and editor requests awaiting replies.
#[derive(Default)]
pub struct McpState {
    next_window: AtomicU64,
    next_request: AtomicU64,
    replies: Mutex<Replies>,
    documents: Mutex<HashMap<String, InitialMap>>,
}

impl McpState {
    pub fn take(&self, window: &str) -> Option<InitialMap> {
        self.documents.lock().unwrap().remove(window)
    }
}

#[tauri::command]
pub fn take_initial_mind_map(window: WebviewWindow) -> Option<InitialMap> {
    window.state::<McpState>().take(window.label())
}

#[tauri::command]
pub fn finish_editor_request(window: WebviewWindow, id: u64, reply: EditorReply) {
    let state = window.state::<McpState>();
    if let Some(sender) = state
        .replies
        .lock()
        .unwrap()
        .remove(&(window.label().to_owned(), id))
    {
        let _ = sender.send(reply);
    };
}

#[derive(Deserialize, schemars::JsonSchema)]
#[serde(rename_all = "camelCase")]
struct WindowId {
    window_id: String,
}

#[derive(Deserialize, Serialize, schemars::JsonSchema)]
#[serde(rename_all = "snake_case")]
enum ZoomMode {
    FitView,
    Free,
}

#[derive(Deserialize, schemars::JsonSchema)]
#[serde(rename_all = "camelCase")]
struct SetZoomMode {
    window_id: String,
    mode: ZoomMode,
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
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct SetDocumentTitle {
    window_id: String,
    revision: String,
    /// Single line of 1–160 characters. Explicit null restores the primary root title.
    #[serde(deserialize_with = "Deserialize::deserialize")]
    title: EditValue<String>,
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

#[derive(Deserialize, schemars::JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct StatusChange {
    node_id: String,
    /// Explicit null removes the task status.
    #[serde(deserialize_with = "Deserialize::deserialize")]
    status: EditValue<TaskStatus>,
}

#[derive(Deserialize, schemars::JsonSchema)]
#[serde(untagged)]
enum EditValue<T> {
    Set(T),
    Clear(()),
}

#[derive(Deserialize, schemars::JsonSchema)]
#[serde(rename_all = "camelCase")]
struct UpdateStatuses {
    window_id: String,
    revision: String,
    changes: Vec<StatusChange>,
}

#[derive(Deserialize, schemars::JsonSchema)]
#[serde(rename_all = "camelCase")]
struct QueryTasks {
    window_id: String,
    /// Include this topic and its descendants. Defaults to the document root.
    root_id: Option<String>,
    /// Filter the result rows. Omit to return all tasks.
    statuses: Option<Vec<TaskStatus>>,
}

#[derive(Serialize, schemars::JsonSchema)]
#[serde(rename_all = "camelCase")]
struct TaskItem {
    node_id: String,
    title: String,
    status: TaskStatus,
}

#[derive(Serialize, schemars::JsonSchema)]
struct TaskReport {
    revision: String,
    total: usize,
    done: usize,
    tasks: Vec<TaskItem>,
}

fn failure(message: impl ToString) -> CallToolResult {
    CallToolResult::error(vec![ContentBlock::text(message.to_string())])
}

// rmcp tools fail with a whole CallToolResult, so the helpers they `?` on return the same type.
#[allow(clippy::result_large_err)]
impl FluffyMindServer {
    async fn editor(
        &self,
        label: &str,
        update: Option<EditorUpdate<'_>>,
    ) -> Result<Json<Snapshot>, CallToolResult> {
        self.request(
            label,
            update,
            Duration::from_secs(5),
            "Editor did not respond. Read the window again before retrying.",
        )
        .await
        .map(|(snapshot, _)| Json(snapshot))
    }

    async fn request(
        &self,
        label: &str,
        update: Option<EditorUpdate<'_>>,
        wait: Duration,
        late: &str,
    ) -> Result<(Snapshot, Option<String>), CallToolResult> {
        if self.app.get_webview_window(label).is_none() {
            return Err(failure("Unknown window ID."));
        }
        let state = self.app.state::<McpState>();
        let id = state.next_request.fetch_add(1, Ordering::Relaxed);
        let (send, recv) = oneshot::channel();
        let key = (label.to_owned(), id);
        state.replies.lock().unwrap().insert(key.clone(), send);
        let expires = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_millis() as u64
            + wait.as_millis() as u64;
        let sent = self.app.emit_to(
            EventTarget::window(label),
            "mcp-editor",
            EditorRequest {
                id,
                expires,
                update: update.as_ref(),
            },
        );
        let result = match sent {
            Ok(()) => match tokio::time::timeout(wait, recv).await {
                Ok(Ok(EditorReply::Ok { snapshot, image })) => Ok((snapshot, image)),
                Ok(Ok(EditorReply::Error { message })) => Err(failure(message)),
                _ => Err(failure(late)),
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
            Some(EditorUpdate::Document {
                revision,
                document: DocumentData::from(&map),
            }),
        )
        .await
    }
}

#[derive(Serialize, Deserialize, schemars::JsonSchema)]
pub struct Snapshot {
    revision: String,
    document: DocumentData,
}

#[derive(Serialize, schemars::JsonSchema)]
#[serde(rename_all = "camelCase")]
struct WindowList {
    window_ids: Vec<String>,
    /// Display title keyed by window ID.
    titles: HashMap<String, String>,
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
    #[tool(description = "List open editor window IDs and their document titles.")]
    async fn list_mind_maps(&self) -> Json<WindowList> {
        let windows = self.app.webview_windows();
        let mut ids: Vec<_> = windows.keys().cloned().collect();
        ids.sort();
        let titles = windows
            .into_iter()
            .filter_map(|(id, window)| window.title().ok().map(|title| (id, title)))
            .collect();
        Json(WindowList {
            window_ids: ids,
            titles,
        })
    }

    #[tool(description = "Read an open window's current document and revision.")]
    async fn get_mind_map(
        &self,
        Parameters(args): Parameters<WindowId>,
    ) -> Result<Json<Snapshot>, CallToolResult> {
        self.editor(&args.window_id, None).await
    }

    #[tool(description = "Fit the active canvas in this window once. Keeps the document revision.")]
    async fn fit_view(
        &self,
        Parameters(args): Parameters<WindowId>,
    ) -> Result<Json<Snapshot>, CallToolResult> {
        self.editor(
            &args.window_id,
            Some(EditorUpdate::Viewport { mode: "once" }),
        )
        .await
    }

    #[tool(
        description = "Take a PNG picture of what the document's canvas shows now (at most 1600 px on the long side), to check a layout by eye. Call fit_view first to get every node in the picture."
    )]
    async fn capture_view(
        &self,
        Parameters(args): Parameters<WindowId>,
    ) -> Result<CallToolResult, CallToolResult> {
        let (_, image) = self
            .request(
                &args.window_id,
                Some(EditorUpdate::Capture { capture: 1600 }),
                Duration::from_secs(20),
                "Window did not answer the capture request.",
            )
            .await?;
        let image = image.ok_or_else(|| failure("Editor returned no image."))?;
        Ok(CallToolResult::success(vec![ContentBlock::image(
            image,
            "image/png",
        )]))
    }

    #[tool(
        description = "Keep the active canvas fitted on resize, or freeze its current view in free mode."
    )]
    async fn set_zoom_mode(
        &self,
        Parameters(args): Parameters<SetZoomMode>,
    ) -> Result<Json<Snapshot>, CallToolResult> {
        self.editor(
            &args.window_id,
            Some(EditorUpdate::Viewport {
                mode: match args.mode {
                    ZoomMode::FitView => "fit_view",
                    ZoomMode::Free => "free",
                },
            }),
        )
        .await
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
        description = "Set the document title at the last read revision without changing topics, filename or viewport. Pass null to follow the primary root title. Returns the document and revision."
    )]
    async fn set_document_title(
        &self,
        Parameters(args): Parameters<SetDocumentTitle>,
    ) -> Result<Json<Snapshot>, CallToolResult> {
        let title = match &args.title {
            EditValue::Set(value) => {
                let title = value.trim();
                validate_document_title(title).map_err(failure)?;
                Some(title)
            }
            EditValue::Clear(()) => None,
        };
        self.editor(
            &args.window_id,
            Some(EditorUpdate::Title {
                revision: &args.revision,
                title,
            }),
        )
        .await
    }

    #[tool(
        description = "Edit one node at the last read revision. Add, rename, set or clear its Markdown note or title color, or move its subtree to a parent and sibling position."
    )]
    async fn edit_node(
        &self,
        Parameters(args): Parameters<EditNode>,
    ) -> Result<Json<Snapshot>, CallToolResult> {
        let Json(current) = self.editor(&args.window_id, None).await?;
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
                font_size: None,
                photo: None,
                root_position: None,
                status: None,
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
                } => map
                    .move_node(&args.node_id, parent_id, before_id, side)
                    .map_err(failure)?,
                NodeEdit::Add { .. } => unreachable!(),
            }
        }
        self.update(&args.window_id, &args.revision, map).await
    }

    #[tool(
        description = "Set or clear multiple topic statuses atomically at the given revision. Use explicit null to make a topic ordinary."
    )]
    async fn update_task_statuses(
        &self,
        Parameters(args): Parameters<UpdateStatuses>,
    ) -> Result<Json<Snapshot>, CallToolResult> {
        let Json(current) = self.editor(&args.window_id, None).await?;
        if current.revision != args.revision {
            return Err(failure("Document changed. Read the window again."));
        }
        let mut map = MindMap::from(current.document);
        if args.changes.is_empty() || args.changes.len() > map.nodes.len() {
            return Err(failure("Provide one change per target topic."));
        }
        let indices: HashMap<_, _> = map
            .nodes
            .iter()
            .enumerate()
            .map(|(i, n)| (n.id.clone(), i))
            .collect();
        let mut seen = std::collections::HashSet::new();
        for change in args.changes {
            if !seen.insert(change.node_id.clone()) {
                return Err(failure("Duplicate node ID."));
            }
            let index = indices
                .get(&change.node_id)
                .ok_or_else(|| failure("Unknown node ID."))?;
            map.nodes[*index].status = match change.status {
                EditValue::Set(status) => Some(status),
                EditValue::Clear(()) => None,
            };
        }
        self.update(&args.window_id, &args.revision, map).await
    }

    #[tool(
        description = "List tasks in a subtree, optionally filtering by statuses. Counts cover all tasks in scope before filtering; ordinary topics are excluded."
    )]
    async fn query_tasks(
        &self,
        Parameters(args): Parameters<QueryTasks>,
    ) -> Result<Json<TaskReport>, CallToolResult> {
        let Json(snapshot) = self.editor(&args.window_id, None).await?;
        let map = MindMap::from(snapshot.document);
        let mut pending = if let Some(id) = &args.root_id {
            vec![map
                .nodes
                .iter()
                .find(|n| &n.id == id)
                .ok_or_else(|| failure("Unknown root ID."))?]
        } else {
            map.nodes
                .iter()
                .rev()
                .filter(|n| n.parent_id.is_none())
                .collect()
        };
        let mut children = HashMap::new();
        for node in &map.nodes {
            if let Some(parent) = node.parent_id.as_deref() {
                children.entry(parent).or_insert_with(Vec::new).push(node);
            }
        }
        let mut report = TaskReport {
            revision: snapshot.revision,
            total: 0,
            done: 0,
            tasks: Vec::new(),
        };
        while let Some(node) = pending.pop() {
            if let Some(status) = node.status {
                report.total += 1;
                report.done += usize::from(status == TaskStatus::Done);
                if args
                    .statuses
                    .as_ref()
                    .is_none_or(|states| states.contains(&status))
                {
                    report.tasks.push(TaskItem {
                        node_id: node.id.clone(),
                        title: node.title.clone(),
                        status,
                    });
                }
            }
            if let Some(branch) = children.get(node.id.as_str()) {
                pending.extend(branch.iter().rev().copied());
            }
        }
        Ok(Json(report))
    }

    #[tool(description = "Read the agent guide bundled with this version of fluffy-mind.")]
    async fn get_instructions(&self) -> String {
        include_str!("../../../../../plugins/fluffy-mind/skills/fluffy-mind/SKILL.md").to_owned()
    }

    #[tool(
        description = "Create a new unsaved mind map and open it in its own editable fluffy-mind window. Choose the initial canvas with view (mind_map or node_graph). Supply a version 1 document with a primary root and connected trees; additional roots require rootPosition. Use the user's language for topic titles."
    )]
    async fn create_mind_map(
        &self,
        Parameters(args): Parameters<CreateMap>,
    ) -> Result<Json<CreatedMap>, CallToolResult> {
        let map = MindMap::from(args.document);
        map.validate().map_err(failure)?;

        let app = self.app.clone();
        tauri::async_runtime::spawn_blocking(move || open_map_window(&app, &map, args.view))
            .await
            .map_err(failure)?
            .map(Json)
            .map_err(failure)
    }
}

fn open_map_window(app: &AppHandle, map: &MindMap, view: CanvasView) -> tauri::Result<CreatedMap> {
    let initial = app.state::<McpState>();
    let id = initial.next_window.fetch_add(1, Ordering::Relaxed);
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
    let _ = BOUND.set(listener.local_addr()?);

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

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn title_edits_require_an_explicit_value_even_when_restoring_the_default() {
        let schema = schemars::schema_for!(SetDocumentTitle);
        assert!(schema.as_value()["required"]
            .as_array()
            .unwrap()
            .contains(&json!("title")));
        let mut args = json!({"windowId": "main", "revision": "r1"});
        assert!(serde_json::from_value::<SetDocumentTitle>(args.clone()).is_err());
        args["title"] = json!(null);
        let clear: SetDocumentTitle = serde_json::from_value(args).unwrap();
        assert!(matches!(clear.title, EditValue::Clear(())));
        let update = EditorUpdate::Title {
            revision: &clear.revision,
            title: None,
        };
        assert_eq!(
            serde_json::to_value(update).unwrap(),
            json!({"revision": "r1", "title": null})
        );
    }
}
