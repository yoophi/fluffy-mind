import { Select } from "@yoophi/app-kit-react";
import { Ban, Circle, CircleCheck, CircleDot } from "lucide-react";
import { statusLabels, type ChangeStatus, type TaskStatus } from "../model/document";
import type { PlacedNode } from "../model/layout";

const statusIcons = { todo: Circle, doing: CircleDot, blocked: Ban, done: CircleCheck };
const statusKeys = [undefined, "todo", "doing", "blocked", "done"] as const;

export function TopicIcon({ node }: { node: PlacedNode }) {
  if (!node.status) return null;
  const Icon = statusIcons[node.status];
  const label = statusLabels[node.status];
  return <span className="topic-icon" data-status={node.status} title={label}><Icon size={14} role="img" aria-label={label} /></span>;
}

export function ChildProgress({ node }: { node: PlacedNode }) {
  const total = node.taskTotal - Number(Boolean(node.status));
  const done = node.taskDone - Number(node.status === "done");
  return <ProgressRing total={total} done={done} scope="하위 작업" />;
}

export function ProgressRing({ total, done, scope, label = `${scope} ${total}개 중 ${done}개 완료 (${Math.round(100 * done / total)}%)` }: {
  total: number; done: number; scope: string; label?: string;
}) {
  if (!total) return null;
  return <span className="child-progress" title={label}>
    <svg width="18" height="18" viewBox="0 0 20 20" role="img" aria-label={label}>
      <circle cx="10" cy="10" r="7" fill="none" stroke="var(--border)" strokeWidth="3" />
      {done > 0 && <circle cx="10" cy="10" r="7" fill="none" stroke="var(--primary)" strokeWidth="3"
        pathLength="100" strokeDasharray={`${100 * done / total} 100`} transform="rotate(-90 10 10)" />}
    </svg>
  </span>;
}

export function TaskStatusControl({ node, disabled, change }: { node: PlacedNode; disabled?: boolean; change: ChangeStatus }) {
  return <Select className="task-status" data-status={node.status} aria-label="작업 상태"
      title="Alt+1 대기, Alt+2 진행 중, Alt+3 차단, Alt+4 완료, Alt+0 일반 토픽"
      onKeyDown={event => {
        if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.nativeEvent.isComposing) return;
        const digit = /^Digit([0-4])$/.exec(event.code);
        if (!digit) return;
        event.preventDefault();
        change(node.id, statusKeys[Number(digit[1])]);
      }}
      disabled={disabled} value={node.status ?? ""}
      onChange={event => change(node.id, (event.target.value || undefined) as TaskStatus | undefined)}>
      <option value="">일반 토픽</option>
      {Object.entries(statusLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
    </Select>;
}
