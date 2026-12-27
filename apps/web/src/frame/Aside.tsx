import * as stylex from "@stylexjs/stylex";
import { autorun, observable, runInAction } from "mobx";
import { observer } from "mobx-react-lite";
import { type CSSProperties, useEffect } from "react";
import { useLocation } from "react-router";
import { IconButton, StatusItem, StatusName, toast, ViewDot } from "luic";
import { type AppChat, type AppDef, appAt } from "../app/define";
import { postJson } from "../api/http";
import { ChatView, focusComposer, makeSession } from "../sessions/Dock";
import { useLive } from "../sessions/live";
import { issues } from "../store/issues";
import { GLYPH } from "../ui/icons";
import { media } from "luic/media.stylex";
import { deskMedia } from "../ui/media.stylex";
import { sx } from "../ui/sx";
import { color, part, radius, shadow, size, space, type } from "luic/tokens.stylex";

const OPEN = "aside";

const open = observable.map<string, boolean>(JSON.parse(localStorage.getItem(OPEN) ?? "{}"));
const chats = observable.map<string, string | null>();
autorun(() => localStorage.setItem(OPEN, JSON.stringify(Object.fromEntries(open))));

export const asideOpen = (app: AppDef) => Boolean(app.chat && open.get(app.id));

export async function ready(app: AppDef) {
  if (!app.chat || chats.get(app.id)) return;
  const session = await app.chat.session().catch(() => null);
  runInAction(() => chats.set(app.id, session));
}

async function begin(app: AppDef, chat: AppChat) {
  const session = await makeSession(`@${chat.agent} `);
  if (!session) return;
  try {
    await chat.keep(session);
    runInAction(() => chats.set(app.id, session));
  } catch (error) {
    toast((error as Error).message);
  }
}

function put(app: AppDef, on: boolean) {
  if (!app.chat) return;
  runInAction(() => open.set(app.id, on));
  if (!on) return;
  void ready(app).then(async () => {
    if (!chats.get(app.id)) await begin(app, app.chat!);
    requestAnimationFrame(() => requestAnimationFrame(() => focusComposer()));
  });
}

export const openAside = () => put(appAt(), true);
export const toggleAside = () => put(appAt(), !asideOpen(appAt()));

export const Aside = observer(function Aside() {
  const app = appAt(useLocation().pathname), on = asideOpen(app), session = chats.get(app.id) ?? null;
  useEffect(() => { void ready(app); }, [app]);
  return on && session ? <Pane key={session} session={session} name={app.name} /> : null;
});

const FILL: CSSProperties = { background: "var(--bg-panel)" };

const unread = (session: string | null) => (session ? [...issues.inbox.values()].filter((r) => r.session === session && r.read === null).map((r) => r.id) : []);

const Pane = observer(function Pane({ session, name }: { session: string; name: string }) {
  const s = useLive(session)!, waits = unread(session).join(" ");
  useEffect(() => { if (waits) void postJson("/api/inbox/read", { keys: waits.split(" ") }); }, [waits]);
  return (
    <aside {...sx("chat-open", a.pane)} style={FILL} aria-label={`Chat with ${name}`}>
      <header {...stylex.props(a.head)}>
        <h2 {...stylex.props(a.title)}>{name}</h2>
        <IconButton size="sm" round label="Close" title="Close  Ctrl J" icon={GLYPH.close} onClick={toggleAside} />
      </header>
      <ChatView s={s} />
    </aside>
  );
});

export const AsideItem = observer(function AsideItem() {
  const app = appAt(useLocation().pathname), session = chats.get(app.id) ?? null, s = useLive(app.chat ? session : null, false);
  if (!app.chat) return null;
  const on = asideOpen(app);
  return (
    <StatusItem title="Chat  Ctrl J" onClick={toggleAside}>
      <StatusName>{s?.working && !on ? "Working" : "Chat"}</StatusName>
      {!on && unread(session).length > 0 && <ViewDot inline />}
    </StatusItem>
  );
});

const a = stylex.create({
  pane: {
    position: "fixed",
    top: { default: space["--space-8"], [media.phone]: 0 },
    right: { default: 8, [media.phone]: 0 },
    bottom: { default: "var(--status-bar-h)", [media.phone]: part["--floor"] },
    width: { default: 400, [media.phone]: "100%" },
    zIndex: { default: null, [deskMedia.narrow]: 12 },
    display: "flex",
    flexDirection: "column",
    boxSizing: "border-box",
    borderWidth: { default: "0.5px", [media.phone]: 0 },
    borderStyle: { default: "solid", [media.phone]: "none" },
    borderColor: { default: color["--border-2"], [media.phone]: "currentcolor" },
    borderRadius: { default: radius["--radius-panel"], [media.phone]: 0 },
    boxShadow: { default: shadow["--shadow-panel"], [deskMedia.narrow]: shadow["--shadow-modal"], [media.phone]: "none" },
    overflow: "hidden",
    containerType: "inline-size",
  },
  head: { display: "flex", alignItems: "center", justifyContent: "space-between", flex: "none", boxSizing: "border-box", height: size["--row"], paddingLeft: space["--space-16"], paddingRight: space["--space-10"] },
  title: { margin: 0, fontFamily: type["--font-title"], fontSize: type["--font-size-sm"], fontWeight: type["--weight-medium"], color: color["--text-1"] },
});
