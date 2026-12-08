import { isTauri } from "@tauri-apps/api/core";
import { homeDir } from "@tauri-apps/api/path";
import { useEffect, useRef, useState } from "react";
import type { AgentChatClient, AgentChatSnapshot } from "@yoophi/workbench-agent-client";
import type { AgentDescriptor } from "@yoophi/workbench-client";
import { bindDocumentSession, documentSession, loadSelection, output, saveSelection, workspaceClient, type DocumentSession, type Selection } from "../../../entities/agent";

const ended = ["failed", "closed", "lost", "uncertain"];

/**
 * One agent session for this window's document. `generation` changes when the window opens another document.
 * The agent works in the document's folder, or home for an unsaved one.
 */
export function useAgent(path: string | null, generation: number) {
  const live = useRef<AgentChatClient | null>(null);
  const [agents, setAgents] = useState<AgentDescriptor[]>([]);
  const [selection, setSelection] = useState(loadSelection);
  const [snapshot, setSnapshot] = useState<AgentChatSnapshot>();
  const [run, setRun] = useState("");
  const [queue, setQueue] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const busy = useRef(false);
  const current = useRef(path);
  current.current = path;
  /** The agent's own session ID for this document, kept here until an unsaved document gets a path. */
  const known = useRef<DocumentSession | null>(null);
  const runGeneration = useRef(-1);
  const session = snapshot?.sessions.find(item => item.id === run);
  const over = !!session && ended.includes(session.status);

  useEffect(() => {
    if (!isTauri()) return;
    let client: AgentChatClient | undefined;
    let cancelled = false;
    setAgents([]);
    setSnapshot(undefined);
    setRun("");
    setQueue([]);
    setError("");
    setLoading(true);
    known.current = null;
    void (async () => {
      try {
        const workspace = current.current?.replace(/[/\\][^/\\]*$/, "") ?? await homeDir();
        if (cancelled) return;
        client = workspaceClient(workspace);
        live.current = client;
        client.subscribe(next => { if (!cancelled) setSnapshot(next); });
        output(await client.connect());
        const catalog = output(await client.listAgents());
        if (cancelled) return;
        setAgents(catalog);
        if (!catalog.length) setError("사용할 수 있는 에이전트가 없습니다.");
      } catch (reason) {
        if (!cancelled) setError(String(reason));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
      if (live.current === client) live.current = null;
      // Closing the workspace ends its session on the server; dispose covers a client that never connected.
      void client?.closeWorkspace().catch(() => undefined).finally(() => client?.dispose());
    };
  }, [generation]);

  // A stored choice may name an agent or model this machine no longer offers.
  const agent = agents.find(item => item.id === selection.agent) ?? agents[0];
  const model = agent?.models?.some(item => item.id === selection.model) ? selection.model : "";

  function select(next: Selection) {
    if (next.agent === agent?.id && next.model === model) return;
    setSelection(next);
    saveSelection(next);
    // A session keeps the agent and model it started with, so the next message starts a new one.
    if (run) void live.current?.closeSession(run).catch(() => undefined);
    setRun("");
    setQueue([]);
  }

  // The agent reports its session ID when the session is created or resumed.
  useEffect(() => {
    const created = session?.events.filter(({ event }) => event.type === "lifecycle" && event.status === "sessionCreated").pop()?.event;
    if (!session || created?.type !== "lifecycle" || runGeneration.current !== generation) return;
    known.current = { agent: session.agentId, session: created.message };
    // An unsaved document has no path yet; this runs again when the first save gives it one.
    if (path) bindDocumentSession(path, known.current);
  }, [session, path, generation]);

  async function start() {
    const client = live.current;
    if (!client || !agent) return false;
    const runId = crypto.randomUUID();
    setRun(runId);
    runGeneration.current = generation;
    const bound = current.current ? documentSession(current.current) : known.current;
    try {
      output(await client.createSession({
        runId, agentId: agent.id, modelId: model || null, permissionMode: "default",
        // A session belongs to one agent; another agent starts fresh and replaces the binding.
        ...(bound?.agent === agent.id && { resumeSessionId: bound.session, resumePolicy: "resumeIfAvailable" as const }),
      }));
      return true;
    } catch (reason) {
      setError(String(reason));
      return false;
    }
  }

  /** Queues a message; it is sent once the session is ready. Starts the session on the first message. */
  async function submit(text: string) {
    if (!text.trim() || busy.current || !live.current || !agent) return false;
    busy.current = true;
    setError("");
    try {
      if ((!run || over) && !(await start())) return false;
      setQueue(list => [...list, text]);
      return true;
    } finally {
      busy.current = false;
    }
  }

  useEffect(() => {
    const client = live.current;
    const next = queue[0];
    if (!client || !run || next === undefined || session?.status !== "ready" || session.streamError) return;
    setQueue(list => list.slice(1));
    client.send(run, next).then(output).catch(reason => {
      setError(String(reason));
      setQueue([]);
    });
  }, [queue, run, session]);

  function respondPermission(permissionId: string, optionId: string) {
    live.current?.respondPermission(run, permissionId, optionId).then(output).catch(reason => setError(String(reason)));
  }

  return {
    agents, agent, model, select, session, queue, loading, submit, respondPermission,
    connection: snapshot?.connection,
    error: error || session?.error || session?.streamError || "",
  };
}
