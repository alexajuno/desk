import type { ReactNode } from "react";
import type { State } from "../lib/desk";

const line = { fill: "none", stroke: "currentColor", strokeWidth: 1.5, strokeLinecap: "round", strokeLinejoin: "round" } as const;

export const NOEL_RAIL: Record<"inbox" | "todos" | "issues" | "chats" | "life" | "extensions", ReactNode> = {
  inbox: (
    <svg viewBox="0 0 16 16"><g {...line}>
      <rect x="2.5" y="7.25" width="11" height="6.75" rx="1.25" /><rect x="1.5" y="4.5" width="13" height="2.75" rx="1" /><path d="M8 4.5V14" />
      <path d="M8 4.4C7.1 1.7 4.2 1 4 2.9 3.9 4 5.6 4.4 8 4.4ZM8 4.4C8.9 1.7 11.8 1 12 2.9 12.1 4 10.4 4.4 8 4.4Z" />
    </g></svg>
  ),
  todos: (
    <svg viewBox="0 0 16 16"><g {...line}><circle cx="8" cy="8" r="6.25" /><path d="M5.5 8.25l2 2 3.25-3.75" /></g></svg>
  ),
  issues: (
    <svg viewBox="0 0 16 16"><g {...line}><path d="M8 1.4 4.7 5.4H6L3.5 8.7H5L2.2 12.2H13.8L11 8.7H12.5L10 5.4H11.3Z" /><path d="M8 12.2V14.6" /></g></svg>
  ),
  chats: (
    <svg viewBox="0 0 16 16"><g {...line}><circle cx="8" cy="10.8" r="3.7" /><circle cx="8" cy="5.2" r="2.1" /><path d="M5.3 3.2H10.7M6.5 3.2V1.2H9.5V3.2" /></g>
      <circle cx="8" cy="10" r=".75" fill="currentColor" /><circle cx="8" cy="12.2" r=".75" fill="currentColor" /></svg>
  ),
  life: (
    <svg viewBox="0 0 16 16"><g {...line}><path d="M3.75 1.75h8.5M3.75 14.25h8.5M4.9 1.75v2.1c0 .9.4 1.6 1.1 2.2L8 8l2-1.95c.7-.6 1.1-1.3 1.1-2.2v-2.1M4.9 14.25v-2.1c0-.9.4-1.6 1.1-2.2L8 8l2 1.95c.7.6 1.1 1.3 1.1 2.2v2.1" /></g></svg>
  ),
  extensions: (
    <svg viewBox="0 0 16 16"><g {...line}>
      <rect x="5" y="1.6" width="7.6" height="3" rx="1" />
      <path d="M6 4.6V8.4L3 10.4C1.7 11.3 1.5 12.9 2.4 13.8 3.2 14.6 4.5 14.6 5.5 13.9L10.1 10.8C11 10.2 11.6 9.3 11.6 8.2V4.6" />
    </g></svg>
  ),
};

const cap = (
  <g>
    <circle cx="7" cy="1.55" r="1" fill="none" strokeWidth=".9" style={{ stroke: "var(--decor-gold)" }} />
    <rect x="5.4" y="2.5" width="3.2" height="1.7" rx=".5" style={{ fill: "var(--decor-gold)" }} />
  </g>
);

export function NoelStateIcon({ state, size = 14, className }: { state: State; size?: number; className?: string }) {
  const style = { color: `var(--state-${state})` };
  const ring = <circle cx="7" cy="8.6" r="4.5" fill="none" stroke="currentColor" strokeWidth="1.5" />;
  const on = { style: { stroke: "var(--on-fill)" }, fill: "none", strokeWidth: 1.4, strokeLinecap: "round", strokeLinejoin: "round" } as const;
  return (
    <svg width={size} height={size} viewBox="0 0 14 14" style={style} className={className}>
      {state === "backlog" && <circle cx="7" cy="8.6" r="4.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeDasharray="1.3 1.527" strokeDashoffset=".65" />}
      {state === "running" && <>{ring}<path d="M7 6.1a2.5 2.5 0 0 1 0 5Z" fill="currentColor" /></>}
      {state === "waiting" && <>{ring}<path d="M5.9 7.2v2.8M8.1 7.2v2.8" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" /></>}
      {state === "landing" && <>{ring}<path d="M7 8.6V6.1A2.5 2.5 0 1 1 5.1 7Z" fill="currentColor" /></>}
      {state === "done" && <><circle cx="7" cy="8.6" r="5.2" fill="currentColor" /><path d="M4.7 8.7l1.6 1.6 3-3.2" {...on} /></>}
      {state === "dropped" && <><circle cx="7" cy="8.6" r="5.2" fill="currentColor" /><path d="M5.4 7l3.2 3.2M8.6 7l-3.2 3.2" {...on} /></>}
      {cap}
    </svg>
  );
}
