import { invoke, isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { flushSync } from "react-dom";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  canMoveTo, demoMap, layoutMap, maxDepth, maxNodes, maxTitleLength,
  newMap, openDocument, saveDocument, exportMarkdown, type OpenedDocument, type SavedLayout, type BranchSide, type MindMap,
} from "../../../entities/mind-map";

type EditorRequest = {
  id: number;
  expires: number;
  update: { revision: string; document: MindMap } | null;
};

/** Where a title is being edited: on the canvas or in the outline. */
export type EditSurface = "canvas" | "outline";

export function useEditor(initialMap: MindMap | null = null) {
  const [map, setMap] = useState(() => {
    if (initialMap) return initialMap;
    const blank = isTauri()
      ? getCurrentWindow().label.startsWith("document-")
      : new URLSearchParams(window.location.search).has("new");
    return blank ? newMap() : demoMap();
  });
  const [savedMap, setSavedMap] = useState<MindMap | null>(initialMap ? null : map);
  const [selectedId, setSelected] = useState(map.rootId);
  const [editing, setEditing] = useState<{ id: string; surface: EditSurface } | null>(null);
  const [path, setPath] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [openedFile, setOpenedFile] = useState<OpenedDocument | null>(null);
  const [openGeneration, setOpenGeneration] = useState(0);
  const canvasSnapshot = useRef<SavedLayout | null>(null);
  const busy = useRef(false);
  const layout = useMemo(() => layoutMap(map), [map]);
  const selected = layout.byId.get(selectedId) ?? layout.nodes[0];
  const dirty = map !== savedMap;
  const snapshot = useRef({ map, path, dirty });
  snapshot.current = { map, path, dirty };

  const noteDraft = useRef<{ id: string; text: string } | null>(null);
  const noteWrite = useRef(Promise.resolve());

  function commitNote() {
    const draft = noteDraft.current;
    noteDraft.current = null;
    if (!draft) return;
    const current = snapshot.current;
    const node = current.map.nodes.find(item => item.id === draft.id);
    const note = draft.text.trim() ? draft.text : undefined;
    if (!node || node.note === note) return;
    const updated = { ...current.map, nodes: current.map.nodes.map(item =>
      item.id === draft.id ? { ...item, note } : item) };
    flushSync(() => setMap(updated));
    if (current.path && /\.ya?ml$/i.test(current.path)) {
      noteWrite.current = noteWrite.current.then(async () => {
        await saveCurrent(updated, current.path);
      }).catch((cause: unknown) => setError(String(cause)));
    }
  }

  async function saveCurrent(map = snapshot.current.map, path = snapshot.current.path) {
    await document.fonts.ready;
    // Background windows may not paint during multi-window quit.
    if (document.visibilityState === "visible") {
      await new Promise<void>(resolve => {
        const fallback = window.setTimeout(resolve, 100);
        requestAnimationFrame(() => requestAnimationFrame(() => {
          window.clearTimeout(fallback);
          resolve();
        }));
      });
    }
    const savedPath = await saveDocument(map, path, canvasSnapshot.current, openedFile?.sourceMarkdown ?? null);
    if (savedPath === null) return false;
    setPath(savedPath);
    flushSync(() => setSavedMap(map));
    return true;
  }

  async function mayLeave() {
    if (!snapshot.current.dirty) return true;
    const choice = await invoke<string>("confirm_unsaved_changes");
    if (choice === "Save") return saveCurrent();
    return choice === "Discard";
  }

  function open() {
    void runFileAction(async () => {
      if (!(await mayLeave())) return;
      const opened = await openDocument();
      if (opened) replaceMap(opened);
    });
  }

  function save() {
    void runFileAction(async () => { await saveCurrent(); });
  }

  function exportFile(original: boolean) {
    void runFileAction(async () => {
      if (original) {
        const source = openedFile?.sourceMarkdown;
        if (!source) throw new Error("This document has no imported Markdown source.");
        await exportMarkdown(source.filename, source.text);
        return;
      }
      const tree = layoutMap(snapshot.current.map);
      const lines = tree.nodes.map(node => {
        const indent = "  ".repeat(Math.max(0, node.depth - 1));
        const title = node.title.replace(/[\\`*_{}\[\]<>#!|~]/g, "\\$&");
        if (!node.depth) return "# " + title.replace(/\n/g, " ") + "\n";
        return indent + "- " + title.replace(/\n/g, "  \n" + indent + "  ");
      });
      await exportMarkdown("Mind map.md", lines.join("\n") + "\n");
    });
  }

  const revision = useMemo(() => crypto.randomUUID(), [map]);
  const handleMcp = useRef<((request: EditorRequest) => void) | null>(null);
  handleMcp.current = ({ id, expires, update }) => {
    let result = null;
    let error = null;
    try {
      if (Date.now() >= expires) throw new Error("Request expired.");
      if (busy.current || editing || noteDraft.current) throw new Error("Editor is busy. Finish the current edit and retry.");
      if (update) {
        if (revision !== update.revision) throw new Error("Document changed. Read the window again.");
        flushSync(() => {
          setMap(update.document);
          setSelected(current => update.document.nodes.some(n => n.id === current) ? current : update.document.rootId);
        });
      }
      result = liveMap.current;
    } catch (cause) {
      error = String(cause);
    }
    void invoke("finish_editor_request", { id, result, error }).catch(cause => setError(String(cause)));
  };
  const liveMap = useRef({ document: map, revision });
  liveMap.current = { document: map, revision };

  const commands = useRef({ open, save, close, exportFile });
  commands.current = { open, save, close, exportFile };

  function close() {
    void runFileAction(async () => {
      if (await mayLeave()) await getCurrentWindow().destroy();
    });
  }

  useEffect(() => {
    if (!isTauri()) return;
    const win = getCurrentWindow();
    const listeners = [
      win.listen<EditorRequest>("mcp-editor", ({ payload }) => handleMcp.current?.(payload)),
      win.onCloseRequested((event) => {
        event.preventDefault();
        commands.current.close();
      }),
      win.listen<string>("document-action", ({ payload }) => {
        if (payload === "open-document") commands.current.open();
        if (payload === "save-document") commands.current.save();
        if (payload === "export-map" || payload === "export-original") commands.current.exportFile(payload === "export-original");
      }),
    ];
    for (const listener of listeners) void listener.catch((cause) => setError(String(cause)));
    return () => {
      for (const listener of listeners) void listener.then((stop) => stop()).catch(() => {});
    };
  }, []);

  const hasOriginal = !!openedFile?.sourceMarkdown;
  useEffect(() => {
    if (!isTauri()) return;
    function updateMenu() {
      void invoke("set_original_export_available", { available: hasOriginal })
        .catch((cause: unknown) => setError(String(cause)));
    }
    updateMenu();
    window.addEventListener("focus", updateMenu);
    return () => window.removeEventListener("focus", updateMenu);
  }, [hasOriginal]);

  function replaceMap(opened: OpenedDocument) {
    const { document, path: filePath } = opened;
    setOpenedFile(opened);
    setOpenGeneration(value => value + 1);
    canvasSnapshot.current = null;
    setMap(document);
    setSavedMap(/\.(md|markdown)$/i.test(filePath) ? null : document);
    setPath(filePath);
    setSelected(document.rootId);
    setEditing(null);
    setError(null);
  }

  async function runFileAction(action: () => Promise<void>) {
    if (busy.current) return;
    const input = document.activeElement;
    if (input instanceof HTMLInputElement || input instanceof HTMLTextAreaElement) flushSync(() => input.blur());
    commitNote();
    busy.current = true;
    setEditing(null);
    setPending(true);
    setError(null);
    try {
      await noteWrite.current;
      await action();
    } catch (cause) {
      setError(String(cause));
    } finally {
      busy.current = false;
      setPending(false);
    }
  }

  function move(id: string, parentId: string, side: BranchSide, beforeId: string | null, order: "branch" | "outline" = "branch") {
    if (busy.current) return;
    const node = layout.byId.get(id);
    const parent = layout.byId.get(parentId);
    if (!node || !parent || !canMoveTo(layout, node, parent)) return;

    const rootBranch = parentId === map.rootId;
    const direction = rootBranch ? side : parent.direction;
    const siblings = layout.nodes.filter((candidate) =>
      candidate.parentId === parentId && (order === "outline" || candidate.direction === direction),
    );
    const currentIndex = siblings.findIndex((candidate) => candidate.id === id);
    if (currentIndex >= 0 && node.direction === direction && (siblings[currentIndex + 1]?.id ?? null) === beforeId) return;

    const nodes = map.nodes.filter((candidate) => candidate.id !== id);
    const lastSibling = siblings.filter((candidate) => candidate.id !== id).pop();
    const insertAt = beforeId !== null
      ? nodes.findIndex((candidate) => candidate.id === beforeId)
      : lastSibling ? nodes.findIndex((candidate) => candidate.id === lastSibling.id) + 1 : nodes.length;
    if (insertAt < 0) return;

    nodes.splice(insertAt, 0, {
      id,
      parentId,
      title: node.title,
      note: node.note,
      color: node.color,
      side: rootBranch && direction === "left" ? "left" : undefined,
    });
    setMap({ ...map, nodes });
    setSelected(id);
  }

  function insert(sibling: boolean, surface: EditSurface = "canvas") {
    if (busy.current || map.nodes.length >= maxNodes) return;
    const parent = sibling ? selected.parentId : selected.id;
    if (parent === null || (!sibling && selected.depth >= maxDepth)) return;
    const id = crypto.randomUUID();
    const nodes = [...map.nodes];
    // Siblings follow array order: a new sibling goes right below the selection, a new child last.
    nodes.splice(sibling ? nodes.findIndex(node => node.id === selected.id) + 1 : nodes.length, 0, {
      id,
      parentId: parent,
      title: "New topic",
      side: sibling && parent === map.rootId && selected.direction === "left" ? "left" : undefined,
    });
    setMap({ ...map, nodes });
    setSelected(id);
    setEditing({ id, surface });
  }

  async function remove() {
    if (busy.current || selected.parentId === null) return;
    const removed = new Set<string>([selected.id]);
    for (const node of layout.nodes) {
      if (node.parentId !== null && removed.has(node.parentId)) removed.add(node.id);
    }
    if (removed.size > 1) {
      const descendants = removed.size - 1;
      const ok = isTauri()
        ? await invoke<boolean>("confirm_delete", { descendants })
        : window.confirm(`Delete this topic and its ${descendants} descendants?`);
      if (!ok || busy.current) return;
    }
    // Functional update: an MCP edit may have landed while the dialog was open.
    setMap(current => ({ ...current, nodes: current.nodes.filter((node) => !removed.has(node.id)) }));
    setSelected(selected.parentId);
    setEditing(null);
  }

  function rename(id: string, title: string) {
    setEditing(null);
    const value = Array.from(title.trim()).slice(0, maxTitleLength).join("");
    if (busy.current || !value || layout.byId.get(id)?.title === value) return;
    setMap((current) => ({
      ...current,
      nodes: current.nodes.map((node) => node.id === id ? { ...node, title: value } : node),
    }));
  }

  return {
    changeNote: (id: string, text: string) => { noteDraft.current = { id, text }; },
    commitNote,
    openGeneration, openedFile, canvasSnapshot, map, layout, selected, editing, path, dirty, pending, error,
    select: setSelected,
    edit: (id: string, surface: EditSurface = "canvas") => { setSelected(id); setEditing({ id, surface }); },
    cancelEdit: () => setEditing(null),
    clearError: () => setError(null),
    rename,
    insert,
    move,
    remove,
    canAddChild: map.nodes.length < maxNodes && selected.depth < maxDepth,
    canAddSibling: map.nodes.length < maxNodes && selected.parentId !== null,
    create: () => {
      const url = new URL(window.location.href);
      url.searchParams.set("new", "");
      window.open(url, "_blank", "noopener");
    },
    open,
    save,
  };
}
