import { invoke, isTauri } from "@tauri-apps/api/core";
import { homeDir } from "@tauri-apps/api/path";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import { useAgent, type AgentOptions } from "@yoophi/workbench-agent-chat";
import type { ConnectionInfo } from "@yoophi/workbench-client";

// The MCP tools take a window ID, and it changes between app runs, so each session is told its window once.
const sessionNote = (window: string) =>
  `[fluffy-mind] 이 대화는 fluffy-mind 창 "${window}"에 열린 문서에 대한 것입니다. fluffy-mind MCP 도구의 window_id 에는 "${window}"를 쓰세요. `
  + `메시지가 @node#<id> "<제목>" 줄로 시작하면 사용자가 그 토픽을 선택하고 한 말이며, <id>는 MCP 도구의 node_id 입니다.\n\n`;

/** Matches the note whatever window it named: a resumed conversation began in an earlier app run. */
export const sessionNotePattern = /^\[fluffy-mind\][^\n]*\n\n/;

const wiring: Omit<AgentOptions, "sessionKey" | "cwd"> = {
  // The Agentic Workbench server runs the ACP agents; a plain browser has none.
  connection: isTauri() ? () => invoke<ConnectionInfo>("agent_connection") : null,
  mcp: { name: "fluffy-mind", url: () => invoke<string | null>("mcp_url") },
  storagePrefix: "fluffy-mind",
  intro: () => sessionNote(getCurrentWebviewWindow().label),
};

/**
 * One agent session for this window's document, kept under the document's path.
 * The agent works in the document's folder, or home for an unsaved one.
 */
export const useDocumentAgent = (path: string | null, generation: number) =>
  useAgent({ ...wiring, sessionKey: path, cwd: () => path?.replace(/[/\\][^/\\]*$/, "") ?? homeDir() }, generation);
