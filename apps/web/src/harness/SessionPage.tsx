// /sessions/<id>: one session of desk's harness (the server's harness/), its SDK messages drawn as they are, and a
// composer. /sessions/new starts a new one.
import { Fragment, useEffect, useLayoutEffect, useReducer, useRef, useState } from "react";
import { Navigate, useParams } from "react-router";
import { Bar } from "../frame/Bar";
import { markdown } from "../lib/markdown";

interface Block {
  type: string;
  text?: string;
  thinking?: string;
  id?: string;
  name?: string;
  input?: Record<string, unknown>;
  tool_use_id?: string;
  content?: string | Block[];
  is_error?: boolean;
}

// The SDK's message, as getSessionMessages and query() give it: only the fields drawn here.
interface Message {
  type: string;
  subtype?: string;
  uuid?: string;
  parent_tool_use_id?: string | null;
  message?: { content?: string | Block[] };
  event?: { type: string; index?: number; content_block?: Block; delta?: { type: string; text?: string; thinking?: string } };
  is_error?: boolean;
  errors?: string[];
}

interface State {
  messages: Message[];
  streaming: Block[]; // the reply's blocks while they stream, until the SDK gives each whole
  working: boolean;
}

type Action = { type: "hello"; messages: Message[]; working: boolean } | { type: "message"; message: Message } | { type: "working"; working: boolean };

function reduce(s: State, a: Action): State {
  if (a.type === "hello") return { messages: a.messages, streaming: [], working: a.working };
  if (a.type === "working") return { ...s, working: a.working, streaming: a.working ? s.streaming : [] }; // a stopped turn's half block goes
  const m = a.message;
  if (m.parent_tool_use_id) return s; // a subagent's
  if (m.type === "stream_event") {
    const e = m.event!;
    if (e.type === "content_block_start") return { ...s, streaming: [...s.streaming.slice(0, e.index), { ...e.content_block!, text: "", thinking: "" }] };
    if (e.type === "content_block_delta" && (e.delta?.text || e.delta?.thinking)) {
      const streaming = [...s.streaming];
      const b = streaming[e.index!];
      if (b) streaming[e.index!] = { ...b, text: b.text! + (e.delta.text ?? ""), thinking: b.thinking! + (e.delta.thinking ?? "") };
      return { ...s, streaming };
    }
    return s;
  }
  if (m.uuid && s.messages.some((x) => x.uuid === m.uuid)) return s;
  if (m.type === "assistant") return { ...s, messages: [...s.messages, m], streaming: s.streaming.map(() => ({ type: "done" })) };
  if (m.type === "user" || (m.type === "result" && m.is_error) || m.subtype === "compact_boundary") return { ...s, messages: [...s.messages, m] };
  return s;
}

const blocks = (m: Message): Block[] => {
  const c = m.message?.content;
  return typeof c === "string" ? [{ type: "text", text: c }] : c ?? [];
};

const textOf = (content: string | Block[] | undefined) =>
  typeof content === "string" ? content : (content ?? []).map((b) => (b.type === "text" ? b.text : `[${b.type}]`)).join("\n");

// What a tool call's folded line names after the tool.
function about(input: Record<string, unknown> = {}): string {
  const v = input.command ?? input.file_path ?? input.pattern ?? input.url ?? input.query ?? input.description ?? Object.values(input).find((x) => typeof x === "string");
  return typeof v === "string" ? v.split("\n")[0] : "";
}

export function NewSession() {
  return <Navigate to={`/sessions/${crypto.randomUUID()}`} replace />;
}

export function SessionPage() {
  const { id = "" } = useParams();
  const [s, dispatch] = useReducer(reduce, { messages: [], streaming: [], working: false });
  const ws = useRef<WebSocket | null>(null);
  const [draft, setDraft] = useState("");
  const scroll = useRef<HTMLDivElement>(null);
  const atEnd = useRef(true);

  useEffect(() => {
    let closed = false;
    const open = () => {
      const socket = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/api/sessions/${id}`);
      socket.onmessage = (e) => dispatch(JSON.parse(e.data));
      socket.onclose = () => { if (!closed) setTimeout(open, 1000); };
      ws.current = socket;
    };
    open();
    return () => { closed = true; ws.current?.close(); };
  }, [id]);

  useLayoutEffect(() => {
    const el = scroll.current;
    if (el && atEnd.current) el.scrollTop = el.scrollHeight;
  });

  const results = new Map<string, Block>();
  for (const m of s.messages) for (const b of blocks(m)) if (b.type === "tool_result") results.set(b.tool_use_id!, b);
  const first = s.messages.find((m) => m.type === "user" && blocks(m).some((b) => b.type === "text"));
  const title = first ? textOf(first.message?.content).split("\n")[0] : "New session";
  useEffect(() => { document.title = `${title} · desk`; }, [title]);

  const send = () => {
    if (!draft.trim()) return;
    ws.current?.send(JSON.stringify({ type: "send", text: draft }));
    setDraft("");
    atEnd.current = true;
  };

  return (
    <>
      <Bar crumb={<span className="bar-title">{title}</span>} />
      <div className="scroll" ref={scroll} onScroll={(e) => {
        const el = e.currentTarget;
        atEnd.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
      }}>
        <div className="h-chat">
          {s.messages.map((m, i) => <Fragment key={m.uuid ?? i}>{drawn(m, results)}</Fragment>)}
          {s.streaming.map((b, i) => <Fragment key={`streaming-${i}`}>{b.type !== "done" && drawnBlock(b, results, true)}</Fragment>)}
          {s.working && <div className="h-working">Working…</div>}
        </div>
      </div>
      <form className="h-composer" onSubmit={(e) => { e.preventDefault(); send(); }}>
        <textarea value={draft} rows={3} placeholder="Message Claude" autoFocus onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(); } }} />
        {s.working && !draft.trim()
          ? <button type="button" onClick={() => ws.current?.send(JSON.stringify({ type: "interrupt" }))}>Stop</button>
          : <button type="submit" className="primary" disabled={!draft.trim()}>Send</button>}
      </form>
    </>
  );
}

function drawn(m: Message, results: Map<string, Block>) {
  if (m.type === "result") return <div className="h-note h-error">{m.errors?.join("\n") || m.subtype}</div>;
  if (m.subtype === "compact_boundary") return <div className="h-note">Compacted</div>;
  if (m.type === "user") {
    const said = blocks(m).filter((b) => b.type !== "tool_result");
    return said.length ? <div className="h-you">{textOf(said)}</div> : null;
  }
  if (m.type === "assistant") return blocks(m).map((b, i) => <Fragment key={i}>{drawnBlock(b, results)}</Fragment>);
  return null;
}

function drawnBlock(b: Block, results: Map<string, Block>, streaming = false) {
  if (b.type === "text") return <div className="h-text" dangerouslySetInnerHTML={{ __html: markdown(b.text ?? "") }} />;
  if (b.type === "thinking") {
    return (
      <details className="h-fold">
        <summary>{streaming ? "Thinking…" : "Thought"}</summary>
        <pre>{b.thinking}</pre>
      </details>
    );
  }
  if (b.type === "tool_use") {
    const result = results.get(b.id!);
    return (
      <details className={`h-fold${result?.is_error ? " h-error" : ""}`}>
        <summary><b>{b.name}</b> {about(b.input)}</summary>
        <pre>{JSON.stringify(b.input, null, 2)}</pre>
        {result && <pre>{textOf(result.content)}</pre>}
      </details>
    );
  }
  return null;
}
