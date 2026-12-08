import { ArrowUp, ChevronDown, ChevronUp } from "lucide-react";
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { threadRows, withoutNote } from "../../../features/agent-chat";
import type { Agent } from "./agent-models";

const NotePreview = lazy(() => import("./note-preview"));

/** Floating over the canvas: a message box, with the conversation above it once it has started. */
export function AgentChat({ agent }: { agent: Agent }) {
  const [draft, setDraft] = useState("");
  const [open, setOpen] = useState(true);
  const thread = useRef<HTMLDivElement>(null);
  const { session } = agent;
  const rows = useMemo(() => threadRows(session?.events ?? []), [session?.events]);
  const waiting = agent.queue.map(withoutNote);
  const shown = !!session && open;

  useEffect(() => {
    thread.current?.scrollTo({ top: thread.current.scrollHeight });
  }, [rows, waiting.length, session?.permissions.length, shown]);

  async function send() {
    const text = draft.trim();
    if (!text) return;
    setDraft("");
    setOpen(true);
    if (!(await agent.submit(text))) setDraft(current => current || text);
  }

  return (
    <section className="agent-chat" aria-label="에이전트 대화">
      {shown && (
        <div className="agent-thread" ref={thread} role="log" aria-live="polite">
          {session.historyIncomplete && <p className="agent-thread-note">일부 대화 기록을 가져오지 못했습니다.</p>}
          {agent.mapReadOnly && <p className="agent-thread-note">이 에이전트는 맵을 고칠 수 없습니다.</p>}
          {rows.map(row => row.role === "user"
            ? <p key={row.key} className="agent-message-user">{withoutNote(row.text)}</p>
            : <Suspense key={row.key} fallback={null}><NotePreview note={row.text} /></Suspense>)}
          {waiting.map((text, index) => <p key={index} className="agent-message-user" data-pending="true">{text}</p>)}
          {session.permissions.map(permission => (
            <div key={permission.id} className="agent-permission" role="group" aria-label={permission.title}>
              <p>{permission.title}</p>
              <div>{permission.options.map(option => (
                <button type="button" key={option.optionId} disabled={permission.responding}
                  onClick={() => agent.respondPermission(permission.id, option.optionId)}>{option.name}</button>
              ))}</div>
            </div>
          ))}
          {session.status === "busy" && !session.permissions.length && <p className="agent-thread-note">응답 중…</p>}
        </div>
      )}
      {agent.error && <p className="agent-chat-error" role="alert">{agent.error}</p>}
      <form className="agent-input" onSubmit={event => { event.preventDefault(); void send(); }}>
        {session && (
          <button type="button" aria-label={open ? "대화 접기" : "대화 펼치기"} aria-expanded={open} onClick={() => setOpen(!open)}>
            {open ? <ChevronDown size={16} /> : <ChevronUp size={16} />}
          </button>
        )}
        <textarea rows={1} value={draft} aria-label="에이전트에게 보낼 메시지" disabled={!agent.agent}
          placeholder={agent.agent ? "이 맵에 대해 무엇이든 물어보세요" : agent.loading ? "에이전트 연결 중…" : "에이전트를 쓸 수 없습니다"}
          onChange={event => setDraft(event.target.value)}
          onKeyDown={event => {
            // Enter also confirms a Korean IME composition; that Enter must not send.
            if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
            event.preventDefault();
            void send();
          }} />
        <button type="submit" className="agent-send" aria-label="보내기" disabled={!agent.agent || !draft.trim()}><ArrowUp size={16} /></button>
      </form>
    </section>
  );
}
