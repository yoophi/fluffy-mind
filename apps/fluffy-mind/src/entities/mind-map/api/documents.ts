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

export function saveDocument(document: MindMap, previousPath: string | null, layout: SavedLayout | null, sourceMarkdown: MarkdownSource | null) {
  return invoke<string | null>("save_mind_map", { document, previousPath, layout, sourceMarkdown });
}

export function exportPng(png: Uint8Array) {
  return invoke<void>("export_png", png);
}

export function exportMarkdown(filename: string, text: string) {
  return invoke<void>("export_markdown", { filename, text });
}
