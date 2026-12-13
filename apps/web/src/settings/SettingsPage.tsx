// Settings, as Linear's (linear.app/<workspace>/settings, measured 17 Oct): its own sidebar in place of the app's, with
// Back to app and a list of pages, and each page a 640px column of cards, one row per setting. desk keeps what it
// has a setting for: Preferences (the theme, how an issue's steps card starts, whether the stash comes back on the next
// message) and Workflows & automations (the two auto-close toggles). The server's settings are settings.ts. Linear keeps the auto-close toggles under each team; desk
// has no teams, so they are desk's.
import * as stylex from "@stylexjs/stylex";
import { observer } from "mobx-react-lite";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Navigate, useLocation, useParams } from "react-router";
import { usePage } from "../api/page";
import { reason } from "../api/http";
import { deskPath, Go } from "../app/nav";
import * as push from "../lib/push";
import { Bar } from "../frame/Bar";
import { look, PALETTES, patchSettings, setPalette, setTheme, THEMES } from "./choices";
import { useEditorKeys } from "../issues/IssueView";
import { ui } from "../store/ui";
import { join } from "../ui/Button";
import { GLYPH } from "../ui/icons";
import { openMenu, toggled } from "../ui/menu";
import { toast } from "../ui/toast";

interface Settings {
  sub_issue_auto_close: boolean;
  parent_auto_close: boolean;
  stash_back_on_send: boolean;
  command_details: boolean;
  voice_auto_send: boolean;
}

const PAGES: { group: string; pages: { slug: string; title: string; icon: ReactNode }[] }[] = [
  { group: "Personal", pages: [{ slug: "preferences", title: "Preferences", icon: GLYPH.sliders }] },
  { group: "Issues", pages: [{ slug: "workflow", title: "Workflows & automations", icon: GLYPH.parent }] },
];
export const TITLES: Record<string, string> = Object.fromEntries(PAGES.flatMap((g) => g.pages).map((p) => [p.slug, p.title]));

// Every setting, by its page and its card's heading, as its row names it: each Row draws its own from here, and search
// finds them by it (search/settings.ts).
export const SETTINGS = [
  { page: "preferences", section: "Interface and theme", id: "theme", title: "Interface theme", about: "Follow the system, or keep desk light or dark" },
  { page: "preferences", section: "Interface and theme", id: "palette", title: "Palette", about: "Linear's colours, or your own Paper and oneui, JetBrains' Islands, or Noel's Christmas" },
  { page: "preferences", section: "Composer", id: "stash_back_on_send", title: "Bring the stash back on send",
    about: "What Ctrl S put away comes back into the box as soon as you send the next message, as in Claude Code. Off, it waits for Ctrl S" },
  { page: "preferences", section: "Composer", id: "voice_auto_send", title: "Send dictation after a pause",
    about: "A dictated message sends itself a few seconds after you stop speaking, unless you touch it. Off, it waits for Enter" },
  { page: "preferences", section: "Sessions", id: "command_details", title: "Show command details",
    about: "A chat opens the steps its agent took, with each command and what it printed. Off, they fold to one line, such as “Ran 2 commands”, until you click it" },
  { page: "preferences", section: "Notifications", id: "push", title: "Notify this device",
    about: "Each new Inbox row comes to this browser or phone as a notification, even with desk closed" },
  { page: "workflow", section: "Auto-close automations", id: "parent_auto_close", title: "Auto-close parent issues",
    about: "Automatically close an open parent issue when its last sub-issue is closed" },
  { page: "workflow", section: "Auto-close automations", id: "sub_issue_auto_close", title: "Auto-close sub-issues",
    about: "Automatically close all sub-issues when their parent issue is closed" },
];
const SETTING = new Map(SETTINGS.map((s) => [s.id, s]));

// Back to app returns to the last page outside Settings.
let lastApp = "/issues";
export function noteAppPath(path: string) {
  if (!path.startsWith("/settings")) lastApp = path;
}

export const SettingsNav = observer(function SettingsNav() {
  const here = deskPath(useLocation().pathname);
  return (
    <aside className="side settings-side">
      <Go className="nav-item settings-back" to={lastApp}>
        <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M10 3.5L5.5 8l4.5 4.5" /></svg>
        Back to app
      </Go>
      {PAGES.map((g) => (
        <div key={g.group}>
          <div className="nav-label">{g.group}</div>
          {g.pages.map((p) => (
            <Go key={p.slug} className={`nav-item${here === `/settings/${p.slug}` ? " here" : ""}`} to={`/settings/${p.slug}`}>
              {p.icon}<span className="nav-title">{p.title}</span>
            </Go>
          ))}
        </div>
      ))}
    </aside>
  );
});

// A card of settings rows under a section's heading, as Linear's; the first card of a page may have none.
export function Section({ title, about, children }: { title?: string; about?: string; children: ReactNode }) {
  return (
    <section className="set-section">
      {title && <h3>{title}</h3>}
      {about && <p className="set-about">{about}</p>}
      <ul className="set-card">{children}</ul>
    </section>
  );
}

// A setting's row, named as SETTINGS names it, or as it says itself.
export function Row({ id, title = SETTING.get(id)?.title ?? id, about = SETTING.get(id)?.about, children }: {
  id: string; title?: string; about?: string; children: ReactNode;
}) {
  return (
    <li className="set-row">
      <div className="set-text"><label htmlFor={id}>{title}</label>{about && <span>{about}</span>}</div>
      {children}
    </li>
  );
}

// Linear's switch: a 30x20 checkbox drawn as a pill, its knob a 14px circle.
export function Switch({ id, on, change, disabled }: { id: string; on: boolean; change: (on: boolean) => void; disabled?: boolean }) {
  const p = stylex.props(styles.switch);
  return <input id={id} className={join("switch", p.className)} style={p.style} type="checkbox" role="switch" checked={on} disabled={disabled}
    onChange={(e) => change(e.target.checked)} />;
}

const styles = stylex.create({
  switch: {
    cursor: { default: null, ":disabled": "default" },
    opacity: { default: null, ":disabled": 0.5 },
  },
});

// Linear's text field in a row, which saves what was typed when it loses focus or on Enter, and puts back what it held on
// Escape, or when the save says false. clean shapes the text as it is typed, such as an identifier's lowercase; the
// placeholder shows, dimmed, what holds while it is empty, such as a program's default.
export function TextField({ id, value, save, clean = (typed) => typed, placeholder }: {
  id: string; value: string; save: (value: string) => Promise<boolean>; clean?: (typed: string) => string; placeholder?: string;
}) {
  const [shown, setShown] = useState(value);
  const box = useRef<HTMLInputElement>(null);
  const done = useRef(true);
  useEffect(() => { if (done.current) setShown(value); }, [value]);
  function finish(keep: boolean) {
    if (done.current) return;
    done.current = true;
    ui.setEditing(false);
    const next = shown.trim();
    if (keep && next && next !== value) void save(next).then((ok) => { if (!ok) setShown(value); });
    else setShown(value);
    box.current?.blur();
  }
  const keys = useEditorKeys((_e, k) => k === "Enter", finish);
  return (
    <input ref={box} id={id} className="set-input" value={shown} placeholder={placeholder} spellCheck={false} autoComplete="off" {...keys}
      onChange={(e) => setShown(clean(e.target.value))} onFocus={() => { done.current = false; ui.setEditing(true); }} onBlur={() => finish(true)} />
  );
}

const CHEVRON_DOWN = <svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M4.5 6.5L8 10l3.5-3.5" /></svg>;

// The settings, as the server has them, and a change that shows at once and goes back if the server refuses it.
function useSettings(): [Settings | null, (changes: Partial<Settings>) => Promise<void>] {
  const { data } = usePage<Settings>("/api/settings");
  const [shown, setShown] = useState<Settings | null>(null);
  useEffect(() => { if (data) setShown(data); }, [data]);
  const change = async (changes: Partial<Settings>) => {
    if (!shown) return;
    setShown({ ...shown, ...changes });
    const res = await patchSettings(changes);
    if (!res.ok) {
      toast(await reason(res));
      setShown(shown);
    } else setShown(await res.json());
  };
  return [shown, change];
}

// How sessions run; a new one starts on what Claude Code gives it, and the chip by a chat's Send changes that for the chat.
function Sessions() {
  const [shown, change] = useSettings();
  if (!shown) return null;
  return (
    <Section title="Sessions">
      <Row id="command_details">
        <Switch id="command_details" on={shown.command_details} change={(on) => change({ command_details: on })} />
      </Row>
    </Section>
  );
}

const Preferences = observer(function Preferences() {
  const { theme, palette } = look;
  return (
    <Section title="Interface and theme">
      <Row id="theme">
        <button id="theme" type="button" className="set-pick" onClick={(e) => {
          if (toggled(e.currentTarget)) return;
          openMenu({ anchor: e.currentTarget, items: () => THEMES.map(([value, label]) => ({
            icon: GLYPH[value as keyof typeof GLYPH], label, current: value === theme, run: () => setTheme(value) })) });
        }}>
          {THEMES.find(([value]) => value === theme)?.[1]}
          {CHEVRON_DOWN}
        </button>
      </Row>
      <Row id="palette">
        <button id="palette" type="button" className="set-pick" onClick={(e) => {
          if (toggled(e.currentTarget)) return;
          openMenu({ anchor: e.currentTarget, items: () => PALETTES.map(([value, label]) => ({
            label, current: value === palette, run: () => setPalette(value) })) });
        }}>
          {PALETTES.find(([value]) => value === palette)?.[1]}
          {CHEVRON_DOWN}
        </button>
      </Row>
    </Section>
  );
});

// The composer's stash (sessions/Dock.tsx, Composer): whether it comes back as the next message is entered.
function ComposerPrefs() {
  const [shown, change] = useSettings();
  if (!shown) return null;
  return (
    <Section title="Composer">
      <Row id="stash_back_on_send">
        <Switch id="stash_back_on_send" on={shown.stash_back_on_send} change={(on) => change({ stash_back_on_send: on })} />
      </Row>
      <Row id="voice_auto_send">
        <Switch id="voice_auto_send" on={shown.voice_auto_send} change={(on) => change({ voice_auto_send: on })} />
      </Row>
    </Section>
  );
}

const PUSH_BLOCKED: Partial<Record<push.PushState, string>> = {
  denied: "Blocked in the browser’s site settings",
  unsupported: "This browser cannot take push notifications",
};

function Notifications() {
  const [now, setNow] = useState<push.PushState | null>(null);
  useEffect(() => { void push.state().then(setNow); }, []);
  if (!now) return null;
  const change = async (on: boolean) => {
    setNow(on ? "on" : "off");
    try {
      await (on ? push.turnOn() : push.turnOff());
    } catch (error) {
      toast((error as Error).message);
    }
    setNow(await push.state());
  };
  return (
    <Section title="Notifications">
      <Row id="push" about={PUSH_BLOCKED[now]}>
        <Switch id="push" on={now === "on"} disabled={now in PUSH_BLOCKED} change={change} />
      </Row>
    </Section>
  );
}

function Workflow() {
  const [shown, set] = useSettings();
  if (!shown) return null;
  const change = (name: "parent_auto_close" | "sub_issue_auto_close", on: boolean) => set({ [name]: on });
  return (
    <Section title="Auto-close automations" about="Automate closing issues based on status changes to related issues.">
      <Row id="parent_auto_close">
        <Switch id="parent_auto_close" on={shown.parent_auto_close} change={(on) => change("parent_auto_close", on)} />
      </Row>
      <Row id="sub_issue_auto_close">
        <Switch id="sub_issue_auto_close" on={shown.sub_issue_auto_close} change={(on) => change("sub_issue_auto_close", on)} />
      </Row>
    </Section>
  );
}

export function SettingsPage() {
  const { section = "" } = useParams();
  useEffect(() => { document.title = `${TITLES[section] ?? "Settings"} · desk`; }, [section]);
  if (!TITLES[section]) return <Navigate to="/settings/preferences" replace />;
  return (
    <>
      <Bar crumb={<span className="page-title">Settings</span>} />
      <div className="scroll">
        <div className="settings">
          <h1>{TITLES[section]}</h1>
          {section === "workflow" && <p className="set-lead">Manage issue automations and other workflows.</p>}
          {section === "preferences" ? <><Preferences /><ComposerPrefs /><Sessions /><Notifications /></> : <Workflow />}
        </div>
      </div>
    </>
  );
}
