import { Check, ChevronUp, Settings } from "lucide-react";
import { useRef } from "react";
import { ProgressRing } from "../../../entities/mind-map";
import type { Agent } from "./agent-models";

const sessionLabel = {
  creating: "세션 여는 중", ready: "입력 대기", busy: "응답 중", closing: "세션 닫는 중",
  uncertain: "연결 확인 필요", failed: "세션 오류", closed: "종료됨", lost: "연결 끊김",
};

/** Sidebar footer: the agent connection state and the model picker. */
export function AgentBar({ agent, openSettings }: { agent: Agent; openSettings: () => void }) {
  const menu = useRef<HTMLDivElement>(null);
  const state = agent.connection === "reconnecting" ? "서버 재연결 중"
    : agent.connection === "disconnected" ? "서버 연결 끊김"
    : agent.loading ? "연결 중"
    : agent.session ? sessionLabel[agent.session.status]
    : agent.agent ? "대화 준비" : "에이전트 없음";
  const tone = agent.connection === "disconnected" || !agent.agent && !agent.loading ? "off" : agent.session?.status === "busy" ? "busy" : "on";
  const model = agent.agent?.models?.find(item => item.id === agent.model)?.label;
  const percent = agent.usage?.size ? Math.round(100 * agent.usage.used / agent.usage.size) : null;
  return (
    <footer className="agent-bar" aria-label="에이전트">
      <button type="button" className="agent-bar-model" popoverTarget="agent-menu" disabled={!agent.agent} aria-label="모델 선택">
        <span className="agent-dot" data-tone={tone} aria-hidden="true" />
        <span className="agent-bar-name">{model ?? agent.agent?.label ?? "에이전트"}</span>
        <ChevronUp size={14} aria-hidden="true" />
      </button>
      <span className="agent-bar-state" role="status" title={agent.error || undefined}>{agent.error ? "오류" : state}</span>
      {agent.usage && percent !== null && <span className="agent-bar-usage">
        <ProgressRing total={agent.usage.size} done={agent.usage.used} scope="" label={`컨텍스트 사용량 ${percent}%`} />{percent}%
      </span>}
      <div id="agent-menu" ref={menu} popover="auto" className="agent-menu">
        {agent.agents.map(item => (
          <section key={item.id} aria-label={item.label}>
            <h3>{item.label}</h3>
            {[{ id: "", label: "기본 모델" }, ...(item.models ?? [])].map(option => {
              const checked = agent.agent?.id === item.id && agent.model === option.id;
              return (
                <button type="button" role="menuitemradio" aria-checked={checked} key={option.id}
                  onClick={() => { agent.select({ agent: item.id, model: option.id }); menu.current?.hidePopover(); }}>
                  <span>{option.label}</span>{checked && <Check size={15} aria-hidden="true" />}
                </button>
              );
            })}
          </section>
        ))}
        <button type="button" className="agent-menu-settings" onClick={() => { menu.current?.hidePopover(); openSettings(); }}>
          <Settings size={15} aria-hidden="true" /><span>설정…</span><kbd>⌘,</kbd>
        </button>
      </div>
    </footer>
  );
}
