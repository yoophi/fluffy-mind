import { InspectorSection, IconButton, Select } from "@yoophi/app-kit-react";
import { lazy, Suspense, useLayoutEffect, useRef } from "react";
import { PanelRightClose } from "lucide-react";
import { canMoveTo, ChildProgress, maxTitleLength, TaskStatusControl } from "../../../entities/mind-map";
import type { useEditor } from "../../../features/edit-map";
import type { NoteMode } from "./note-panel";

const NotePanel = lazy(() => import("./note-panel"));

export function NodeInspector({ editor, noteMode, noteFocus, onNoteMode, deselect, focusTopic }: {
  editor: ReturnType<typeof useEditor>;
  noteMode: NoteMode;
  noteFocus: number;
  onNoteMode: (mode: NoteMode) => void;
  deselect: () => void;
  focusTopic: () => void;
}) {
  const titleInput = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const input = titleInput.current;
    if (!editor.editing || !input) return;
    input.focus();
    if (editor.editing.seed === undefined) input.select();
    else {
      input.value = editor.editing.seed;
      input.setSelectionRange(input.value.length, input.value.length);
    }
  }, [editor.editing]);

  return (
    <aside className="node-inspector" aria-label="인스펙터" inert={editor.pending || undefined}>
      <header><h2>인스펙터</h2><IconButton type="button" aria-label="선택 해제" onClick={deselect}><PanelRightClose size={17} /></IconButton></header>
      <label>제목<textarea key={JSON.stringify([editor.selected.id, editor.selected.title])} ref={titleInput}
        data-inspector-title rows={2} defaultValue={editor.selected.title}
        onBlur={e => {
          editor.rename(editor.selected.id, e.currentTarget.value);
          e.currentTarget.value = Array.from(e.currentTarget.value.trim()).slice(0, maxTitleLength).join("") || editor.selected.title;
        }}
        onKeyDown={e => {
          if (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) return;
          if (e.key === "Escape") e.currentTarget.value = editor.selected.title;
          else if (e.key !== "Enter" || e.shiftKey) return;
          e.preventDefault();
          e.stopPropagation();
          e.currentTarget.blur();
          focusTopic();
        }} /></label>
      <label>작업 상태<TaskStatusControl node={editor.selected} change={editor.changeStatus} /></label>
      <label>사진 첨부<input type="file" accept="image/*" onChange={event => {
        const file = event.currentTarget.files?.[0];
        event.currentTarget.value = "";
        if (file) void editor.changePhoto(editor.selected.id, file);
      }} /></label>
      {editor.selected.photo && <button type="button" onClick={() => void editor.changePhoto(editor.selected.id)}>사진 제거</button>}
      <label>제목 크기<Select value={editor.selected.fontSize ?? ""}
        onChange={e => editor.changeFontSize(editor.selected.id, Number(e.target.value) || undefined)}>
        <option value="">기본 크기</option>
        {Array.from({ length: 37 }, (_, index) => 12 + index).map(size =>
          <option key={size} value={size}>{size}px</option>)}
      </Select></label>
      <div role="group" aria-label="제목 색상" className="inspector-color-field"><label htmlFor="topic-title-color">제목 색상</label><span className="inspector-color"><input type="color" id="topic-title-color" value={editor.selected.color ?? "#202020"}
        onChange={e => editor.changeColor(editor.selected.id, e.target.value)} />
        <button type="button" disabled={!editor.selected.color} onClick={() => editor.changeColor(editor.selected.id)}>기본색</button></span></div>
      {editor.selected.parentId && <label>부모 토픽<Select value={editor.selected.parentId}
        onChange={e => editor.move(editor.selected.id, { parentId: e.target.value, side: editor.selected.direction, beforeId: null })}>
        {editor.layout.nodes.filter(node => canMoveTo(editor.layout, editor.selected, node)).map(node =>
          <option key={node.id} value={node.id}>{node.title}</option>)}
      </Select></label>}
      {editor.selected.depth === 1 && editor.selected.parentId && <label>가지 방향<Select value={editor.selected.direction}
        onChange={e => editor.move(editor.selected.id, { parentId: editor.selected.parentId!, side: e.target.value === "left" ? "left" : "right", beforeId: null })}>
        <option value="left">왼쪽</option><option value="right">오른쪽</option>
      </Select></label>}
      {editor.selected.taskTotal > Number(!!editor.selected.status) && <div className="inspector-progress">하위 작업 <ChildProgress node={editor.selected} /></div>}
      <InspectorSection aria-label="노트"><Suspense fallback={null}><NotePanel key={editor.selected.id} node={editor.selected} mode={noteMode}
        focusRequest={noteFocus} setMode={onNoteMode}
        change={text => editor.changeNote(editor.selected.id, text)} commit={editor.commitNote} /></Suspense></InspectorSection>
    </aside>
  );
}
