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
use serde::Serialize;
use tauri::{AppHandle, Manager, WebviewWindow, WebviewWindowBuilder};

use crate::{domain::MindMap, infrastructure::DocumentData};

const DEFAULT_ADDR: &str = if cfg!(dev) {
    "127.0.0.1:7442"
} else {
    "127.0.0.1:7441"
};

#[derive(Default)]
pub struct InitialMaps {
    next_id: AtomicU64,
    documents: Mutex<HashMap<String, DocumentData>>,
}

impl InitialMaps {
    pub fn take(&self, window: &str) -> Option<DocumentData> {
        self.documents.lock().unwrap().remove(window)
    }
}

#[tauri::command]
pub fn take_initial_mind_map(window: WebviewWindow) -> Option<DocumentData> {
    window.state::<InitialMaps>().take(window.label())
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
    #[tool(description = "Read the agent guide bundled with this version of fluffy-mind.")]
    async fn get_instructions(&self) -> String {
        include_str!("../../../../../plugins/fluffy-mind/skills/fluffy-mind/SKILL.md").to_owned()
    }

    #[tool(
        description = "Create a new unsaved mind map and open it in its own editable fluffy-mind window. Supply a version 1 document with one root and a connected tree. Use the user's language for topic titles."
    )]
    async fn create_mind_map(
        &self,
        Parameters(data): Parameters<DocumentData>,
    ) -> Result<Json<CreatedMap>, CallToolResult> {
        let map = MindMap::from(data);
        map.validate()
            .map_err(|error| CallToolResult::error(vec![ContentBlock::text(error)]))?;

        let app = self.app.clone();
        tauri::async_runtime::spawn_blocking(move || open_map_window(&app, &map))
            .await
            .map_err(|error| CallToolResult::error(vec![ContentBlock::text(error.to_string())]))?
            .map(Json)
            .map_err(|error| CallToolResult::error(vec![ContentBlock::text(error.to_string())]))
    }
}

fn open_map_window(app: &AppHandle, map: &MindMap) -> tauri::Result<CreatedMap> {
    let initial = app.state::<InitialMaps>();
    let id = initial.next_id.fetch_add(1, Ordering::Relaxed);
    let window_id = format!("mind-map-{id}");
    let mut config = app.config().app.windows[0].clone();
    config.label = window_id.clone();

    initial
        .documents
        .lock()
        .unwrap()
        .insert(window_id.clone(), DocumentData::from(map));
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
