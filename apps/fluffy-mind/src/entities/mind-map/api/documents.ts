import { invoke } from "@tauri-apps/api/core";
import type { MindMap } from "../model/document";

export type SavedLayout = {
  engine: string;
  boxes: Record<string, { x: number; y: number; width: number; height: number }>;
  viewport: { centerX: number; centerY: number; zoom: number };
};
export type MarkdownSource = { filename: string; text: string };
export type OpenedDocument = {
  document: MindMap;
  path: string;
  layout: SavedLayout | null;
  sourceMarkdown: MarkdownSource | null;
};

export function openDocument() {
  return invoke<OpenedDocument | null>("open_mind_map");
}

/** The file Finder handed this window at launch, once. */
export function launchDocument() {
  return invoke<OpenedDocument | null>("launch_mind_map");
}

export function saveDocument(document: MindMap, previousPath: string | null, layout: SavedLayout | null, sourceMarkdown: MarkdownSource | null, historyId: string) {
  return invoke<string | null>("save_mind_map", { document, previousPath, layout, sourceMarkdown, historyId });
}

/** Saves another file without the history and the imported Markdown. Resolves to false when the user cancels. */
export function saveShareCopy(document: MindMap, currentPath: string | null, layout: SavedLayout | null) {
  return invoke<boolean>("save_share_copy", { document, currentPath, layout });
}

/** Asks the user where to save a base64 PNG. Resolves to false when they cancel. */
export function savePng(data: string, name: string) {
  return invoke<boolean>("save_png", { data, name });
}

export function exportMarkdown(filename: string, text: string) {
  return invoke<void>("export_markdown", { filename, text });
}
