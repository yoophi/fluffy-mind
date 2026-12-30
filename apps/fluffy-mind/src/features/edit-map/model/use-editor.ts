import { readNodePhoto } from "./node-photo";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { flushSync } from "react-dom";
import { useEffect, useMemo, useRef, useState } from "react";
import { useDrafts } from "../../drafts";
import { useHistory } from "../../history";
import {
  documentTitle, withDocumentTitle,
  addRoot, attachRoot, detachNode, placeRoot, type CanvasPoint, demoMap, insertNode, layoutMap, maxDepth, maxNodes, maxTitleLength, moveNode,
  newMap, openDocument, launchDocument, removeNodes, subtreeIds, toMarkdownOutline, saveDocument, saveShareCopy, exportMarkdown, savePng, canvasPng, type OpenedDocument, type SavedLayout, type MoveTarget, type TaskStatus, type MindMap,
} from "../../../entities/mind-map";

type EditorSnapshot = { revision: string; document: MindMap };
type TitleCommand = { revision: string; title: string | null };
type ViewportCommand = { mode: "fit_view" | "free" | "once" };
type CaptureCommand = { capture: number };
type EditorRequest = {
  id: number;
  expires: number;
  update: EditorSnapshot | TitleCommand | ViewportCommand | CaptureCommand | null;
};
type EditorReply = { status: "ok"; snapshot: EditorSnapshot; image?: string } | { status: "error"; message: string };

/** Outline moves use document order across both sides of the root. */
export type EditSurface = "canvas" | "outline";

/** What a draft holds: the opened document without its path, which the draft keeps itself. */
type DraftDocument = Omit<OpenedDocument, "path">;

export function useEditor(initialMap: MindMap | null = null) {
  const [map, setMap] = useState(() => {
    if (initialMap) return initialMap;
    const blank = isTauri()
      ? getCurrentWindow().label.startsWith("document-")
      : new URLSearchParams(window.location.search).has("new");
    return blank ? newMap() : demoMap();
  });
  const [savedMap, setSavedMap] = useState<MindMap | null>(initialMap ? null : map);
  const [selectedId, setSelected] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ id: string; seed?: string } | null>(null);
  const [path, setPath] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [openedFile, setOpenedFile] = useState<DraftDocument | null>(null);
  const [openGeneration, setOpenGeneration] = useState(0);
  const canvasSnapshot = useRef<SavedLayout | null>(null);
  const busy = useRef(false);
  const layout = useMemo(() => layoutMap(map), [map.nodes, map.rootId]);
  const title = documentTitle(map);
  useEffect(() => {
    document.title = title;
    if (isTauri()) {
      void invoke("sync_document_title", { title }).catch(cause => setError(String(cause)));
    }
  }, [title]);
  const selected = layout.byId.get(selectedId ?? "") ?? layout.nodes[0];
  const dirty = map !== savedMap;
  const snapshot = useRef({ map, path, dirty });
  snapshot.current = { map, path, dirty };

  const noteDraft = useRef<{ id: string; text: string } | null>(null);
  const noteWrite = useRef(Promise.resolve());

  /** The map with the note being typed, which joins it only when the note loses focus. */
  function withNoteDraft(map: MindMap) {
    const draft = noteDraft.current;
    const node = draft && map.nodes.find(item => item.id === draft.id);
    const note = draft?.text.trim() ? draft.text : undefined;
    if (!node || node.note === note) return map;
    return { ...map, nodes: map.nodes.map(item => item === node ? { ...item, note } : item) };
  }

  const versions = useHistory(map, (cause) => setError(`편집 히스토리: ${String(cause)}`));
  const drafts = useDrafts<DraftDocument>({
    read: () => {
      const { map: saved, path, dirty } = snapshot.current;
      const document = withNoteDraft(saved);
      if (!dirty && document === saved) return null;
      return { title: documentTitle(document), path, history: versions.id(), document: {
        document, layout: canvasSnapshot.current, sourceMarkdown: openedFile?.sourceMarkdown ?? null,
      } satisfies DraftDocument };
    },
    save: () => saveCurrent(),
    restore: async (draft) => {
      if (draft.path) await invoke("remember_file", { path: draft.path });
      replaceMap({ ...draft.document, path: draft.path }, draft.history);
      setSavedMap(null);
    },
    replaceable: (path) => !busy.current && !snapshot.current.dirty && !noteDraft.current
      && (snapshot.current.path === null || snapshot.current.path === path),
    discarded: () => versions.forget(),
    settle: async () => {
      commitNote();
      await noteWrite.current;
      await versions.flush();
    },
    onError: (cause) => setError(String(cause)),
  }, [map, savedMap, path]);

  function commitNote() {
    const current = snapshot.current;
    const updated = withNoteDraft(current.map);
    noteDraft.current = null;
    if (updated === current.map) return;
    flushSync(() => setMap(updated));
    if (current.path && /\.(fluffymind|ya?ml)$/i.test(current.path)) {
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
    await versions.flush();
    const savedPath = await saveDocument(map, path, canvasSnapshot.current, openedFile?.sourceMarkdown ?? null, versions.id());
    if (savedPath === null) return false;
    setPath(savedPath);
    flushSync(() => setSavedMap(map));
    drafts.saved();
    versions.bind(savedPath);
    return true;
  }

  function open() {
    void runFileAction(async () => {
      const leave = await drafts.leave();
      const opened = leave && await openDocument();
      if (!opened) return;
      await leave();
      replaceMap(opened);
      await drafts.show(opened.path);
    });
  }

  function save() {
    void runFileAction(async () => { await saveCurrent(); });
  }

  function exportFile(original: boolean) {
    void runFileAction(async () => {
      if (original) {
        const source = openedFile?.sourceMarkdown;
        if (!source) throw new Error("이 문서에는 가져온 Markdown 원본이 없습니다.");
        await exportMarkdown(source.filename, source.text);
        return;
      }
      await exportMarkdown("마인드맵.md", toMarkdownOutline(snapshot.current.map));
    });
  }

  function mapCanvas() {
    const canvas = document.querySelector<HTMLElement>(".mindmap-canvas");
    if (!canvas) throw new Error("No canvas to capture.");
    return canvas;
  }

  function exportImage() {
    void runFileAction(async () => {
      const map = snapshot.current.map;
      await savePng(await canvasPng(mapCanvas()), map.nodes.find(node => node.id === map.rootId)?.title || "fluffy-mind");
    });
  }

  const [viewportCommand, setViewportCommand] = useState<ViewportCommand>();
  const revision = useMemo(() => crypto.randomUUID(), [map]);
  const handleMcp = useRef<((request: EditorRequest) => void) | null>(null);
  handleMcp.current = ({ id, expires, update }) => {
    const finish = (reply: EditorReply) => void invoke("finish_editor_request", { id, reply }).catch(cause => setError(String(cause)));
    const fail = (cause: unknown) => finish({ status: "error", message: String(cause) });
    let reply: EditorReply;
    try {
      if (Date.now() >= expires) throw new Error("Request expired.");
      if (busy.current || editing || noteDraft.current || document.activeElement?.matches("[data-inspector-title], [data-document-title]")) throw new Error("Editor is busy. Finish the current edit and retry.");
      if (update && "capture" in update) {
        const current = liveMap.current;
        void canvasPng(mapCanvas(), update.capture).then(image => finish({ status: "ok", snapshot: current, image }), fail);
        return;
      }
      if (update && "mode" in update) {
        flushSync(() => setViewportCommand(update));
      } else if (update) {
        if (revision !== update.revision) throw new Error("Document changed. Read the window again.");
        versions.byAgent(() => {
          if ("title" in update) {
            setMap(withDocumentTitle(map, update.title));
            return;
          }
          setMap(update.document);
          setViewportCommand({ mode: "fit_view" });
          setSelected(current => update.document.nodes.some(n => n.id === current) ? current : null);
        });
      }
      reply = { status: "ok", snapshot: liveMap.current };
    } catch (cause) {
      return fail(cause);
    }
    finish(reply);
  };
  const liveMap = useRef({ document: map, revision });
  liveMap.current = { document: map, revision };

  const commands = useRef({ open, save, close, exportFile, exportImage });
  commands.current = { open, save, close, exportFile, exportImage };

  function close() {
    void runFileAction(async () => {
      const leave = await drafts.leave();
      if (!leave) return;
      await leave();
      await versions.flush();
      await getCurrentWindow().destroy();
    });
  }

  useEffect(() => {
    if (!isTauri()) return;
    // a file opened from Finder replaces the starter map
    void launchDocument().then(async (opened) => {
      if (opened) {
        replaceMap(opened);
        await drafts.show(opened.path);
      }
      await drafts.resume();
    }).catch((cause) => setError(String(cause)));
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
        if (payload === "export-image") commands.current.exportImage();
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

  function replaceMap(opened: DraftDocument & { path: string | null }, history?: string | null) {
    const { document, path: filePath } = opened;
    setOpenedFile(opened);
    setOpenGeneration(value => value + 1);
    canvasSnapshot.current = null;
    versions.open(document, filePath, history);
    setMap(document);
    setSavedMap(filePath && /\.(md|markdown)$/i.test(filePath) ? null : document);
    setPath(filePath);
    setSelected(null);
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

  function move(id: string, target: MoveTarget, surface: EditSurface = "canvas") {
    if (busy.current) return;
    const moved = moveNode(map, layout, id, target, surface === "outline");
    if (!moved) return;
    setMap(moved);
    setSelected(id);
  }

  function insert(sibling: boolean) {
    if (busy.current) return;
    const id = crypto.randomUUID();
    const inserted = insertNode(map, selected, sibling, id);
    if (!inserted) return;
    setMap(inserted);
    setSelected(id);
    setEditing({ id });
  }

  async function remove() {
    const parentId = selected.parentId;
    if (busy.current || parentId === null) return;
    const removed = subtreeIds(layout, selected.id);
    if (removed.size > 1) {
      const descendants = removed.size - 1;
      const ok = isTauri()
        ? await invoke<boolean>("confirm_delete", { descendants })
        : window.confirm(`이 토픽과 하위 토픽 ${descendants}개를 삭제할까요?`);
      if (!ok || busy.current) return;
    }
    if (snapshot.current.map !== map) {
      setError("삭제를 확인하는 동안 문서가 바뀌었습니다. 현재 가지를 확인한 뒤 다시 시도하세요.");
      return;
    }
    flushSync(() => {
      setMap(removeNodes(map, removed));
      setSelected(parentId);
      setEditing(null);
    });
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
    title,
    renameDocument: (draft: string) => {
      if (busy.current || draft.trim() === title) return;
      try { setMap(withDocumentTitle(snapshot.current.map, draft)); }
      catch (cause) { setError(String(cause)); }
    },
    attachRoot: (id: string, targetId: string) => {
      if (busy.current) return;
      try { setMap(attachRoot(snapshot.current.map, id, targetId)); }
      catch (cause) { setError(String(cause)); }
    },
    rootAction: (action: "add" | "move" | "detach", id: string, point: CanvasPoint) => {
      if (busy.current) return;
      try {
        const current = snapshot.current.map;
        const next = action === "add" ? addRoot(current, point) : action === "move" ? placeRoot(current, id, point) : detachNode(current, id, point);
        setMap(next);
      } catch (cause) { setError(String(cause)); }
    },
    changePhoto: (id: string, file?: File) => runFileAction(async () => {
      const photo = file ? await readNodePhoto(file) : undefined;
      const current = snapshot.current.map;
      const nodes = current.nodes.map(node => node.id === id ? { ...node, photo } : node);
      if (photo && nodes.reduce((bytes, node) => bytes + (node.photo?.length ?? 0), 0) > 3 * 1024 * 1024) {
        throw new Error("이 문서의 사진 용량을 초과했습니다. 기존 사진을 제거한 후 다시 시도하세요.");
      }
      setMap({ ...current, nodes });
    }),
    changeFontSize: (id: string, fontSize?: number) => {
      if (busy.current) return;
      setMap(current => ({ ...current, nodes: current.nodes.map(node => node.id === id ? { ...node, fontSize } : node) }));
    },
    changeColor: (id: string, color?: string) => {
      if (busy.current) return;
      setMap(current => ({ ...current, nodes: current.nodes.map(node => node.id === id ? { ...node, color } : node) }));
    },
    changeStatus: (id: string, status?: TaskStatus) => {
      if (busy.current) return;
      setMap(current => {
        const node = current.nodes.find(item => item.id === id);
        if (!node || node.status === status) return current;
        return { ...current, nodes: current.nodes.map(item => item.id === id ? { ...item, status } : item) };
      });
    },
    changeNote: (id: string, text: string) => { noteDraft.current = { id, text }; drafts.touch(); },
    commitNote,
    drafts,
    versions,
    /** Puts an earlier version back as the user's own edit. */
    restoreVersion: (version: MindMap) => {
      if (busy.current) return;
      setMap(version);
      setEditing(null);
      setSelected(current => version.nodes.some(node => node.id === current) ? current : null);
    },
    viewportCommand, openGeneration, openedFile, canvasSnapshot, map, layout, selectedId, selected, editing, path, dirty, pending, error,
    select: setSelected,
    edit: (id: string, seed?: string) => { setSelected(id); setEditing({ id, seed }); },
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
    saveShareCopy: () => void runFileAction(async () => { await saveShareCopy(snapshot.current.map, snapshot.current.path, canvasSnapshot.current); }),
  };
}
