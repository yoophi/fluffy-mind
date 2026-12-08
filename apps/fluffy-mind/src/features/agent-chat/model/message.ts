/** A topic the user attached to a message. */
export type Mention = { id: string; title: string };

// The MCP tools take a window ID, and it changes between app runs, so each session is told its window once.
export const sessionNote = (window: string) =>
  `[fluffy-mind] 이 대화는 fluffy-mind 창 "${window}"에 열린 문서에 대한 것입니다. fluffy-mind MCP 도구의 window_id 에는 "${window}"를 쓰세요. `
  + `메시지가 @node#<id> "<제목>" 줄로 시작하면 사용자가 그 토픽을 선택하고 한 말이며, <id>는 MCP 도구의 node_id 입니다.\n\n`;

/** The text sent to the agent: the attached topic on its own first line, then what the user typed. */
export const withMention = (text: string, mention: Mention | null) =>
  mention ? `@node#${mention.id} ${JSON.stringify(mention.title)}\n\n${text}` : text;

/** A sent message split back into what the user typed and the topic attached to it. */
export function readMessage(sent: string): { text: string; mention: Mention | null } {
  const text = sent.replace(/^\[fluffy-mind\][^\n]*\n\n/, "");
  const found = /^@node#(\S+) (".*")\n\n/.exec(text);
  if (!found) return { text, mention: null };
  try {
    return { text: text.slice(found[0].length), mention: { id: found[1], title: JSON.parse(found[2]) } };
  } catch {
    return { text, mention: null };
  }
}
