import "./theme.css";
import { isTauri, invoke } from "@tauri-apps/api/core";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import type { MindMap } from "../entities/mind-map";
import { EditorPage } from "../pages/editor";

const root = createRoot(document.getElementById("root")!);

async function start() {
  const initialMap = isTauri() ? await invoke<MindMap | null>("take_initial_mind_map") : null;
  root.render(<StrictMode><EditorPage initialMap={initialMap} /></StrictMode>);
}

void start().catch((error: unknown) => {
  root.render(<p role="alert">Could not load the mind map: {String(error)}</p>);
});
