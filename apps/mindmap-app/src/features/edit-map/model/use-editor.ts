import { invoke, isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { flushSync } from "react-dom";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  canMoveTo, demoMap, layoutMap, maxDepth, maxNodes, maxTitleLength,
  newMap, openDocument, saveDocument, type BranchSide, type MindMap,
} from "../../../entities/mind-map";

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
  const [editingId, setEditing] = useState<string | null>(null);
  const [path, setPath] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const busy = useRef(false);
  const layout = useMemo(() => layoutMap(map), [map]);
  const selected = layout.byId.get(selectedId) ?? layout.nodes[0];
  const dirty = map !== savedMap;
  const snapshot = useRef({ map, path, dirty });
  snapshot.current = { map, path, dirty };

  async function saveCurrent() {
    const { map, path } = snapshot.current;
    const savedPath = await saveDocument(map, path);
    if (savedPath === null) return false;
    setPath(savedPath);
    setSavedMap(map);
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
      if (opened) replaceMap(opened.document, opened.path);
    });
  }

  function save() {
    void runFileAction(async () => { await saveCurrent(); });
  }

  const commands = useRef({ open, save, close });
  commands.current = { open, save, close };

  function close() {
    void runFileAction(async () => {
      if (await mayLeave()) await getCurrentWindow().destroy();
    });
  }

  useEffect(() => {
    if (!isTauri()) return;
    const win = getCurrentWindow();
    const listeners = [
      win.onCloseRequested((event) => {
        event.preventDefault();
        commands.current.close();
      }),
      win.listen<string>("document-action", ({ payload }) => {
        if (payload === "open-document") commands.current.open();
        if (payload === "save-document") commands.current.save();
      }),
    ];
    for (const listener of listeners) void listener.catch((cause) => setError(String(cause)));
    return () => {
      for (const listener of listeners) void listener.then((stop) => stop()).catch(() => {});
    };
  }, []);

  function replaceMap(document: MindMap, filePath: string | null) {
    setMap(document);
    setSavedMap(document);
    setPath(filePath);
    setSelected(document.rootId);
    setEditing(null);
    setError(null);
  }

  async function runFileAction(action: () => Promise<void>) {
    if (busy.current) return;
    const input = document.activeElement;
    if (input instanceof HTMLInputElement || input instanceof HTMLTextAreaElement) flushSync(() => input.blur());
    busy.current = true;
    setEditing(null);
    setPending(true);
    setError(null);
    try {
      await action();
    } catch (cause) {
      setError(String(cause));
    } finally {
      busy.current = false;
      setPending(false);
    }
  }

  function move(id: string, parentId: string, side: BranchSide, beforeId: string | null) {
    if (busy.current) return;
    const node = layout.byId.get(id);
    const parent = layout.byId.get(parentId);
    if (!node || !parent || !canMoveTo(layout, node, parent)) return;

    const rootBranch = parentId === map.rootId;
    const direction = rootBranch ? side : parent.direction;
    const siblings = layout.nodes.filter((candidate) =>
      candidate.parentId === parentId && candidate.direction === direction,
    );
    const currentIndex = siblings.findIndex((candidate) => candidate.id === id);
    if (currentIndex >= 0 && (siblings[currentIndex + 1]?.id ?? null) === beforeId) return;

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
      side: rootBranch && direction === "left" ? "left" : undefined,
    });
    setMap({ ...map, nodes });
    setSelected(id);
  }

  function insert(sibling: boolean) {
    if (busy.current || map.nodes.length >= maxNodes) return;
    const parent = sibling ? selected.parentId : selected.id;
    if (parent === null || (!sibling && selected.depth >= maxDepth)) return;
    const id = crypto.randomUUID();
    setMap({
      ...map,
      nodes: [...map.nodes, {
        id,
        parentId: parent,
        title: "New topic",
        side: sibling && parent === map.rootId && selected.direction === "left" ? "left" : undefined,
      }],
    });
    setSelected(id);
    setEditing(id);
  }

  function remove() {
    if (busy.current || selected.parentId === null) return;
    const removed = new Set<string>([selected.id]);
    for (const node of layout.nodes) {
      if (node.parentId !== null && removed.has(node.parentId)) removed.add(node.id);
    }
    if (removed.size > 1 && !window.confirm(`Delete this topic and its ${removed.size - 1} descendants?`)) return;
    setMap({ ...map, nodes: map.nodes.filter((node) => !removed.has(node.id)) });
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
    map, layout, selected, editingId, path, dirty, pending, error,
    select: setSelected,
    edit: (id: string) => { setSelected(id); setEditing(id); },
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
