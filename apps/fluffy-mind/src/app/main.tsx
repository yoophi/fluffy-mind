import "./theme.css";
import { isTauri, invoke } from "@tauri-apps/api/core";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import type { CanvasView, MindMap } from "../entities/mind-map";
import { EditorPage } from "../pages/editor";

const root = createRoot(document.getElementById("root")!);

async function start() {
  const initial = isTauri() ? await invoke<{ document: MindMap; view: CanvasView } | null>("take_initial_mind_map") : null;
  root.render(<StrictMode><EditorPage initialMap={initial?.document} initialView={initial?.view} /></StrictMode>);
}

void start().catch((error: unknown) => {
  root.render(<p role="alert">Could not load the mind map: {String(error)}</p>);
});
