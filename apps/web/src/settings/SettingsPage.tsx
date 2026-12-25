// Settings, as Linear's (linear.app/<workspace>/settings, measured 17 Oct): its own sidebar in place of the app's, with
// Back to app and a list of pages, and each page a 640px column of cards, one row per setting. desk keeps what it
// has a setting for: Preferences (the theme, how an issue's steps card starts, whether the stash comes back on the next
// message) and Workflows & automations (the two auto-close toggles). The server's settings are settings.ts. Linear keeps the auto-close toggles under each team; desk
// has no teams, so they are desk's.
import * as stylex from "@stylexjs/stylex";
import { observer } from "mobx-react-lite";
import { useEffect, useRef, useState, type ReactElement, type ReactNode } from "react";
import { Navigate, useLocation, useParams } from "react-router";
import { SettingCard, SettingInput, SettingPick, SettingRow, Switch as Toggle } from "luic";
import { usePage } from "../api/page";
import { reason } from "../api/http";
import { deskPath } from "../app/nav";
import * as push from "../lib/push";
import { Bar, BarTitle, Scroll } from "../ui/Page";
import { look, PALETTES, patchSettings, setPalette, setTheme, THEMES } from "./choices";
import { useEditorKeys } from "../issues/IssueView";
import { reloadPages, ui } from "../store/ui";
import { EXTENSIONS_ICON, GLYPH } from "../ui/icons";
import { openMenu, toggled } from "../ui/menu";
import { toast } from "luic";
import { NavItem, NavLabel, NavTitle, Side } from "../ui/Side";
import { color, motion, part, radius, size, space, type } from "../ui/tokens.stylex";

interface Settings {
  sub_issue_auto_close: boolean;
  parent_auto_close: boolean;
  stash_back_on_send: boolean;
  command_details: boolean;
  follow_replies: boolean;
  voice_auto_send: boolean;
  vim_keys: boolean;
  group_by_status: boolean;
  harness_move: boolean;
  harness_compact_steps: boolean;
  harness_compact_quiet: boolean;
  harness_sudo: boolean;
}

const PAGES: { group: string; pages: { slug: string; title: string; icon: ReactElement<{ className?: string }>; to?: string }[] }[] = [
  { group: "Personal", pages: [{ slug: "preferences", title: "Preferences", icon: GLYPH.sliders }] },
  { group: "Issues", pages: [{ slug: "workflow", title: "Workflows & automations", icon: GLYPH.parent }] },
  { group: "Around Claude", pages: [{ slug: "extensions", title: "Extensions", icon: EXTENSIONS_ICON, to: "/extensions" }] },
];
export const TITLES: Record<string, string> = Object.fromEntries(PAGES.flatMap((g) => g.pages).filter((p) => !p.to).map((p) => [p.slug, p.title]));

// Every setting, by its page and its card's heading, as its row names it: each Row draws its own from here, and search
// finds them by it (search/settings.ts).
export const SETTINGS = [
  { page: "preferences", section: "Interface and theme", id: "theme", title: "Interface theme", about: "Follow the system, or keep desk light or dark" },
  { page: "preferences", section: "Interface and theme", id: "palette", title: "Palette", about: "Linear's colours, or your own Paper and oneui, JetBrains' Islands, or Noel's Christmas" },
  { page: "preferences", section: "Agents and search", id: "group_by_status", title: "Group the list by status",
    about: "The Ctrl K box puts what is in review first, then in progress, to do, backlog, waiting and done. Off, it is one list, the last updated first" },
  { page: "preferences", section: "Agents and search", id: "vim_keys", title: "Vim keys in the Ctrl K box",
    about: "The box opens on its list: J and K move, I types, and Esc goes back to the list. Off, it opens ready to type, and the arrows move" },
  { page: "preferences", section: "Composer", id: "stash_back_on_send", title: "Bring the stash back on send",
    about: "What Ctrl S put away comes back into the box as soon as you send the next message, as in Claude Code. Off, it waits for Ctrl S" },
  { page: "preferences", section: "Composer", id: "voice_auto_send", title: "Send dictation after a pause",
    about: "A dictated message sends itself a few seconds after you stop speaking, unless you touch it. Off, it waits for Enter" },
  { page: "preferences", section: "Sessions", id: "command_details", title: "Show command details",
    about: "A chat opens the steps its agent took, with each command and what it printed. Off, they fold to one line, such as “Ran 2 commands”, until you click it" },
  { page: "preferences", section: "Sessions", id: "follow_replies", title: "Follow the reply as it comes",
    about: "A chat keeps to Claude's latest words until you scroll up. Off, it stops once your message is at the top, so you read the reply from its start" },
  { page: "preferences", section: "Notifications", id: "push", title: "Notify this device",
    about: "Each new reply comes to this browser or phone as a notification, even with desk closed" },
  { page: "workflow", section: "Auto-close automations", id: "parent_auto_close", title: "Auto-close parent issues",
    about: "Automatically close an open parent issue when its last sub-issue is closed" },
  { page: "workflow", section: "Auto-close automations", id: "sub_issue_auto_close", title: "Auto-close sub-issues",
    about: "Automatically close all sub-issues when their parent issue is closed" },
];
const SETTING = new Map(SETTINGS.map((s) => [s.id, s]));

// Back to app returns to the last page outside Settings.
let lastApp = "/";
export function noteAppPath(path: string) {
  if (!/^\/(settings|extensions)(\/|$)/.test(path)) lastApp = path;
}

export const SettingsNav = observer(function SettingsNav() {
  const here = deskPath(useLocation().pathname);
  return (
    <Side hook="settings-side">
      <NavItem to={lastApp} xstyle={[nav.child, nav.back]}
        icon={<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M10 3.5L5.5 8l4.5 4.5" /></svg>}>
        Back to app
      </NavItem>
      {PAGES.map((g) => (
        <div key={g.group} {...stylex.props(nav.child)}>
          <NavLabel>{g.group}</NavLabel>
          {g.pages.map((p) => (
            <NavItem key={p.slug} here={p.to ? here.startsWith(p.to) : here === `/settings/${p.slug}`} to={p.to ?? `/settings/${p.slug}`} icon={p.icon}>
              <NavTitle>{p.title}</NavTitle>
            </NavItem>
          ))}
        </div>
      ))}
    </Side>
  );
});

const nav = stylex.create({
  child: { flex: "none" },
  back: { marginBottom: space["--space-8"], color: { default: color["--text-2"], ":hover": color["--text-2"] } },
});

// A card of settings rows under a section's heading, as Linear's; the first card of a page may have none.
export function Section({ title, about, children }: { title?: string; about?: string; children: ReactNode }) {
  return (
    <section {...stylex.props(p.section)}>
      {title && <h3 {...stylex.props(p.heading)}>{title}</h3>}
      {about && <p {...stylex.props(p.about)}>{about}</p>}
      <SettingCard>{children}</SettingCard>
    </section>
  );
}

// A setting's row, named as SETTINGS names it, or as it says itself.
export function Row({ id, title = SETTING.get(id)?.title ?? id, about = SETTING.get(id)?.about, flat, wrap, children }: {
  id: string; title?: string; about?: string; flat?: boolean; wrap?: boolean; children: ReactNode;
}) {
  return <SettingRow id={id} title={title} about={about} flat={flat} wrap={wrap}>{children}</SettingRow>;
}

// Linear's switch: a 30x20 checkbox drawn as a pill, its knob a 14px circle.
export function Switch({ id, on, change, disabled }: { id: string; on: boolean; change: (on: boolean) => void; disabled?: boolean }) {
  return <Toggle id={id} on={on} change={change} disabled={disabled} xstyle={inRow.switch} />;
}

const inRow = stylex.create({ switch: { marginRight: space["--space-6"] } });

// Linear's text field in a row, which saves what was typed when it loses focus or on Enter, and puts back what it held on
// Escape, or when the save says false. clean shapes the text as it is typed, such as an identifier's lowercase; the
// placeholder shows, dimmed, what holds while it is empty, such as a program's default.
export function TextField({ id, value, save, clean = (typed) => typed, placeholder, short, wide }: {
  id: string; value: string; save: (value: string) => Promise<boolean>; clean?: (typed: string) => string; placeholder?: string; short?: boolean; wide?: boolean;
}) {
  const [shown, setShown] = useState(value);
  const box = useRef<HTMLInputElement & HTMLTextAreaElement>(null);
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
  const field = { ref: box, id, value: shown, placeholder, spellCheck: false, autoComplete: "off", ...keys,
    onFocus: () => { done.current = false; ui.setEditing(true); }, onBlur: () => finish(true) };
  if (wide) return <textarea rows={1} {...field} onChange={(e) => setShown(clean(e.target.value.replace(/\n+/g, " ")))} {...stylex.props(area.wide)} />;
  return <SettingInput short={short} {...field} onChange={(e) => setShown(clean(e.target.value))} />;
}

const area = stylex.create({
  wide: {
    display: "block",
    flexBasis: "100%",
    minWidth: 0,
    minHeight: size["--control-lg"],
    boxSizing: "border-box",
    fieldSizing: "content",
    resize: "none",
    overflow: "hidden",
    paddingBlock: 7,
    paddingInline: space["--space-12"],
    borderWidth: "0.5px",
    borderStyle: "solid",
    borderColor: { default: color["--border-field"], ":hover": color["--border-field-hover"] },
    borderRadius: radius["--radius-field"],
    backgroundColor: color["--bg-card"],
    color: { default: color["--text-1"], "::placeholder": color["--text-4"] },
    fontFamily: type["--mono"],
    fontSize: type["--font-size-xs"],
    lineHeight: "18px",
    overflowWrap: "anywhere",
    transitionProperty: "border",
    transitionDuration: motion["--duration-state"],
    outlineStyle: { default: null, ":focus": "solid" },
    outlineWidth: { default: null, ":focus": 1 },
    outlineColor: { default: null, ":focus": color["--btn-primary"] },
    outlineOffset: { default: null, ":focus": -1 },
  },
});

// The settings, as the server has them, and a change that shows at once and goes back if the server refuses it.
export function useSettings(): [Settings | null, (changes: Partial<Settings>) => Promise<void>] {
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
    } else {
      setShown(await res.json());
      await reloadPages();
    }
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
      <Row id="follow_replies">
        <Switch id="follow_replies" on={shown.follow_replies} change={(on) => change({ follow_replies: on })} />
      </Row>
    </Section>
  );
}

const Preferences = observer(function Preferences() {
  const { theme, palette } = look;
  return (
    <Section title="Interface and theme">
      <Row id="theme">
        <SettingPick id="theme" menu onClick={(e) => {
          if (toggled(e.currentTarget)) return;
          openMenu({ anchor: e.currentTarget, items: () => THEMES.map(([value, label]) => ({
            icon: GLYPH[value as keyof typeof GLYPH], label, current: value === theme, run: () => setTheme(value) })) });
        }}>
          {THEMES.find(([value]) => value === theme)?.[1]}
        </SettingPick>
      </Row>
      <Row id="palette">
        <SettingPick id="palette" menu onClick={(e) => {
          if (toggled(e.currentTarget)) return;
          openMenu({ anchor: e.currentTarget, items: () => PALETTES.map(([value, label]) => ({
            label, current: value === palette, run: () => setPalette(value) })) });
        }}>
          {PALETTES.find(([value]) => value === palette)?.[1]}
        </SettingPick>
      </Row>
    </Section>
  );
});

function SearchPrefs() {
  const [shown, change] = useSettings();
  if (!shown) return null;
  return (
    <Section title="Agents and search">
      <Row id="group_by_status">
        <Switch id="group_by_status" on={shown.group_by_status} change={(on) => change({ group_by_status: on })} />
      </Row>
      <Row id="vim_keys">
        <Switch id="vim_keys" on={shown.vim_keys} change={(on) => change({ vim_keys: on })} />
      </Row>
    </Section>
  );
}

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
      <Bar crumb={<BarTitle page>Settings</BarTitle>} />
      <Scroll>
        <div {...stylex.props(p.page)}>
          <h1 {...stylex.props(p.title)}>{TITLES[section]}</h1>
          {section === "workflow" && <p {...stylex.props(p.about)}>Manage issue automations and other workflows.</p>}
          {section === "preferences" ? <><Preferences /><SearchPrefs /><ComposerPrefs /><Sessions /><Notifications /></> : <Workflow />}
        </div>
      </Scroll>
    </>
  );
}

const p = stylex.create({
  page: { width: 640, maxWidth: "calc(100% - 32px)", marginBlock: 0, marginInline: "auto", paddingTop: 19, paddingInline: 0, paddingBottom: 120 },
  title: {
    marginBlock: 0,
    marginInline: space["--space-16"],
    fontFamily: type["--font-title"],
    fontSize: part["--settings-title-size"],
    fontWeight: part["--settings-title-weight"],
    lineHeight: "32px",
    letterSpacing: part["--settings-title-spacing"],
    color: color["--text-1"],
  },
  about: { marginBlock: 0, marginInline: space["--space-16"], fontSize: type["--font-size-sm"], lineHeight: "22px", color: color["--text-3"] },
  section: { marginTop: { default: 48, ":first-of-type": 32 } },
  heading: {
    marginBlock: 0,
    marginInline: space["--space-16"],
    fontSize: type["--font-size-lg"],
    fontWeight: type["--weight-medium"],
    lineHeight: "23px",
    color: color["--text-1"],
  },
});
