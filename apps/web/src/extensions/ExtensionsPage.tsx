// The switch is VS Code's Enable and Disable, whether desk runs it ("a toggle for all extension that desk
// connects to it or not similar to vscode's", the user, 29 Nov); the list says nothing of how a program stands, which
// its status bar item shows ("on extension's listing, i don't think we should display status there"). A setting is
// drawn from its JSON Schema as VS Code's Settings draws one: a switch for a boolean, a menu for an enum, a text field
// for a string or a number, which shows the default dimmed while settings.json leaves it out, and a list as its items,
// to edit in settings.json.
import * as stylex from "@stylexjs/stylex";
import { useEffect, useState, type ReactNode } from "react";
import { observer } from "mobx-react-lite";
import { useParams } from "react-router";
import { SettingCard, SettingPick, Switch, toast } from "luic";
import { reason } from "../api/http";
import { Go } from "../app/nav";
import { useSplash } from "../app/splash";
import { BarApps } from "../frame/Apps";
import { Row, Section, TextField, useSettings } from "../settings/SettingsPage";
import { runCommand } from "../store/extensions";
import { ui } from "../store/ui";
import { GLYPH } from "../ui/icons";
import { openMenu, toggled } from "../ui/menu";
import { Bar, BarCrumb, BarLink, BarSep, BarTitle, Scroll } from "../ui/Page";
import { sx } from "../ui/sx";
import { color, part, radius, space, type } from "../ui/tokens.stylex";

interface Setting {
  key: string;
  type?: string | string[];
  default?: unknown;
  description?: string;
  enum?: unknown[];
  enumDescriptions?: string[];
  pattern?: string;
  value: unknown; // what it holds: settings.json's, else its default
  set: boolean; // settings.json holds it
}

interface Extension {
  name: string;
  displayName: string;
  description: string;
  on: boolean;
  optional: boolean;
  icon: string | null; // its manifest's SVG, drawn in currentColor
  file: string; // the settings.json it is set in
  settings: Setting[];
  commands: { command: string; title: string; category?: string }[];
  mcp: { id: string; label: string; where: string | null; error: string | null }[];
}

const HARNESS = [
  { id: "harness_move", icon: GLYPH.folder, title: "Move", about: "Type /move and the chat carries on in another folder, with that project’s rules" },
  { id: "harness_compact_steps", icon: GLYPH.compact, title: "Compact between steps", about: "A chat over 100k tokens compacts as it finishes a step, keeping what the next needs" },
  { id: "harness_compact_quiet", icon: GLYPH.clock, title: "Compact when quiet", about: "A chat over 100k tokens compacts after 55 quiet minutes, while its cache is warm" },
  { id: "harness_sudo", icon: GLYPH.shell, title: "Root commands", about: "A command that needs root asks for your face or your password in the chat" },
] as const;

// A setting's name as VS Code's Settings shows it, from its key's last part: "jira.tokenCommand" is "Token command".
const titleOf = (key: string) => {
  const words = key.split(".").pop()!.replace(/([a-z0-9])([A-Z])/g, "$1 $2").toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
};

async function send(url: string, method: string, body: unknown): Promise<Extension | null> {
  const res = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
  if (!res?.ok) return toast(res ? await reason(res) : "desk did not answer"), null;
  return (await res.json()) as Extension;
}

export function ExtensionsPage() {
  const { id = "" } = useParams();
  const [list, setList] = useState<Extension[] | null>(null);
  const [harness, setHarness] = useSettings();
  useEffect(() => {
    fetch("/api/extensions").then(async (res) => (res.ok ? setList(await res.json()) : toast(await reason(res))), () => toast("desk did not answer"));
  }, []);
  useSplash(!list || !harness);
  const open = list?.find((e) => e.name === id);
  useEffect(() => { document.title = `${open?.displayName ?? "Extensions"} · desk`; }, [open?.displayName]);
  const took = (e: Extension | null) => e && setList((l) => l?.map((x) => (x.name === e.name ? e : x)) ?? l);
  const turn = async (e: Extension, on: boolean) => {
    took({ ...e, on });
    took((await send(`/api/extensions/${e.name}`, "PUT", { on })) ?? e);
  };
  return (
    <>
      <Bar crumb={id
        ? <><BarLink crumb to="/extensions">Extensions</BarLink><BarSep /><BarCrumb>{open?.displayName ?? id}</BarCrumb></>
        : <><BarApps /><BarTitle page>Extensions</BarTitle></>} />
      <Scroll>
        {list && harness && (
          <div {...stylex.props(x.page)}>
            {!id ? <List list={list} turn={turn} harness={harness} change={setHarness} />
              : open ? <Detail key={open.name} e={open} took={took} turn={turn} />
              : <p {...stylex.props(x.none)}>desk has no extension named {id}.</p>}
          </div>
        )}
      </Scroll>
    </>
  );
}

type Turn = (e: Extension, on: boolean) => Promise<void>;

type Settings = ReturnType<typeof useSettings>;

function List({ list, turn, harness, change }: { list: Extension[]; turn: Turn; harness: NonNullable<Settings[0]>; change: Settings[1] }) {
  return (
    <>
      <Group title="Harness" about="What desk does around every Claude session">
        {HARNESS.map((h) => <HarnessRow key={h.id} {...h} on={harness[h.id]} change={(on) => void change({ [h.id]: on })} />)}
      </Group>
      {list.length > 0 && (
        <Group title="Extensions" about="Connect desk to the rest of your tools">
          {list.map((e) => <ExtensionRow key={e.name} e={e} turn={turn} />)}
        </Group>
      )}
    </>
  );
}

function Group({ title, about, children }: { title: string; about: string; children: ReactNode }) {
  return (
    <section {...stylex.props(x.group)}>
      <h2 {...stylex.props(x.groupHead)}>{title}</h2>
      <p {...stylex.props(x.groupAbout)}>{about}</p>
      <SettingCard>{children}</SettingCard>
    </section>
  );
}

function HarnessRow({ id, icon, title, about, on, change }: (typeof HARNESS)[number] & { on: boolean; change: (on: boolean) => void }) {
  return (
    <li {...stylex.props(x.row)}>
      <span {...sx("ext-tile", x.tile, !on && x.offText)}>{icon}</span>
      <label htmlFor={id} {...stylex.props(x.lines)}>
        <span {...stylex.props(x.name, !on && x.offName)}>{title}</span>
        <span {...stylex.props(x.about, !on && x.offText)}>{about}</span>
      </label>
      <Switch id={id} on={on} change={change} xstyle={x.switch} />
    </li>
  );
}

const ExtensionRow = observer(function ExtensionRow({ e, turn }: { e: Extension; turn: Turn }) {
  return (
    <li {...stylex.props(x.row, x.opens, ui.focused === e.name && x.focus)}>
      <span {...sx("ext-tile", x.tile, !e.on && x.offText)} dangerouslySetInnerHTML={{ __html: e.icon ?? "" }} />
      <Go {...sx("item", x.lines, x.link)} to={`/extensions/${e.name}`} data-key={e.name}
        onMouseMove={() => { if (ui.focused !== e.name) ui.focus(e.name, true); }}>
        <span {...stylex.props(x.name, !e.on && x.offName)}>{e.displayName}</span>
        <span {...stylex.props(x.about, !e.on && x.offText)}>{e.description}</span>
      </Go>
      <Switch id={`ext-${e.name}`} aria-label={`Run ${e.displayName}`} on={e.on} change={(on) => void turn(e, on)} xstyle={x.switch} />
    </li>
  );
});

function Detail({ e, took, turn }: { e: Extension; took: (e: Extension | null) => void; turn: Turn }) {
  const save = async (key: string, value: unknown) => {
    const next = await send(`/api/extensions/${e.name}/settings`, "PATCH", { [key]: value });
    took(next);
    return next !== null;
  };
  const errors = e.mcp.flatMap((m) => m.error ?? []);
  return (
    <>
      <div {...stylex.props(x.head)}>
        <span {...sx("ext-tile", x.tile, x.bigTile)} dangerouslySetInnerHTML={{ __html: e.icon ?? "" }} />
        <span {...stylex.props(x.lines)}>
          <h1 {...stylex.props(x.headName)}>{e.displayName}</h1>
          <span {...stylex.props(x.headAbout)}>{e.description}</span>
        </span>
        <Switch id={`ext-${e.name}`} aria-label={`Run ${e.displayName}`} on={e.on} change={(on) => void turn(e, on)} xstyle={x.headSwitch} />
      </div>
      {errors.map((error) => <p key={error} {...stylex.props(x.error)}>{error}</p>)}
      {e.settings.length > 0 && (
        <Section title="Settings">
          {e.settings.map((s) => <SettingRow key={s.key} s={s} file={e.file} save={save} />)}
        </Section>
      )}
      {e.commands.length > 0 && (
        <Section title="Commands" about="Also in the command menu, Ctrl K">
          {e.commands.map((c) => (
            <Row key={c.command} id={c.command} title={c.title}>
              <SettingPick id={c.command} disabled={!e.on} onClick={() => void runCommand(c.command)}>Run</SettingPick>
            </Row>
          ))}
        </Section>
      )}
    </>
  );
}

function SettingRow({ s, file, save }: { s: Setting; file: string; save: (key: string, value: unknown) => Promise<boolean> }) {
  const type = [s.type ?? typeof s.default].flat()[0];
  const id = s.key;
  if (type === "boolean") return <Row id={id} title={titleOf(s.key)} about={s.description}><Switch id={id} on={s.value === true} change={(on) => void save(s.key, on)} /></Row>;
  if (s.enum) return (
    <Row id={id} title={titleOf(s.key)} about={s.description}>
      <SettingPick id={id} onClick={(m) => {
        if (toggled(m.currentTarget)) return;
        openMenu({ anchor: m.currentTarget, items: () => s.enum!.map((v, n) => ({ label: String(v), hint: s.enumDescriptions?.[n], current: v === s.value, run: () => save(s.key, v) })) });
      }}>{String(s.value)}</SettingPick>
    </Row>
  );
  if (type === "array" || type === "object") return (
    <Row wrap id={id} title={titleOf(s.key)} about={s.description}>
      <span {...stylex.props(x.value)} title={file}>Edit in {file.split("/").pop()}</span>
      <div {...stylex.props(x.code, !s.set && x.fallback)}>
        {[s.value].flat().map((item, n) => <div key={n}>{JSON.stringify(item, null, 1).replace(/\n\s*/g, " ")}</div>)}
      </div>
    </Row>
  );
  // A number field sends a number. The default typed in takes the setting out of settings.json, as desk's own.
  const number = type === "number" || type === "integer";
  const fallback = String(s.default ?? "");
  const short = number || (s.pattern !== undefined && fallback !== "" && fallback.length < 8);
  return (
    <Row wrap={!short} id={id} title={titleOf(s.key)} about={s.description}>
      <TextField id={id} short={short} wide={!short} value={s.set ? String(s.value) : ""} placeholder={fallback}
        save={(typed) => save(s.key, number ? (Number.isNaN(Number(typed)) ? typed : Number(typed)) : typed)} />
    </Row>
  );
}

const x = stylex.create({
  page: { width: 640, maxWidth: "calc(100% - 32px)", marginBlock: 0, marginInline: "auto", paddingTop: 32, paddingInline: 0, paddingBottom: 120 },
  none: { margin: 0, fontSize: type["--font-size-sm"], color: color["--text-3"] },
  group: { marginTop: { default: 48, ":first-child": 0 } },
  groupHead: {
    marginBlock: 0,
    marginInline: space["--space-16"],
    fontSize: type["--font-size-lg"],
    fontWeight: type["--weight-medium"],
    lineHeight: "23px",
    color: color["--text-1"],
  },
  groupAbout: { marginBlock: 0, marginInline: space["--space-16"], fontSize: type["--font-size-sm"], lineHeight: "22px", color: color["--text-3"] },
  row: {
    position: "relative",
    display: "flex",
    alignItems: "center",
    gap: space["--space-12"],
    padding: space["--space-16"],
    "::before": {
      content: { default: null, ":not(:first-child)": "\"\"" } as unknown as string,
      position: "absolute",
      top: 0,
      left: space["--space-16"],
      right: space["--space-16"],
      borderTopWidth: "0.5px",
      borderTopStyle: "solid",
      borderTopColor: color["--hairline"],
    },
  },
  opens: {
    backgroundColor: { default: "transparent", ":hover": color["--bg-hover"] },
    borderStartStartRadius: { default: 0, ":first-child": radius["--radius-card"] },
    borderStartEndRadius: { default: 0, ":first-child": radius["--radius-card"] },
    borderEndStartRadius: { default: 0, ":last-child": radius["--radius-card"] },
    borderEndEndRadius: { default: 0, ":last-child": radius["--radius-card"] },
  },
  focus: { backgroundColor: color["--bg-hover"] },
  link: { textDecorationLine: "none", "::after": { content: "\"\"", position: "absolute", inset: 0 } },
  switch: { position: "relative", zIndex: 1 },
  tile: {
    flex: "none",
    display: "grid",
    placeItems: "center",
    width: 32,
    height: 32,
    boxSizing: "border-box",
    borderWidth: 1,
    borderStyle: "solid",
    borderColor: color["--border-2"],
    borderRadius: part["--ext-tile-radius"],
    color: color["--text-2"],
    "--tile-icon": "16px",
  },
  bigTile: { width: 48, height: 48, "--tile-icon": "24px" },
  lines: { flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 2 },
  name: { fontSize: type["--font-size-sm"], fontWeight: type["--weight-medium"], color: color["--text-1"] },
  about: { fontSize: type["--font-size-xs"], fontWeight: type["--weight-regular"], lineHeight: "normal", color: color["--text-3"] },
  offName: { color: color["--text-3"] },
  offText: { color: color["--text-4"] },
  head: { display: "flex", alignItems: "center", gap: space["--space-16"] },
  headName: {
    margin: 0,
    fontFamily: type["--font-title"],
    fontSize: type["--font-size-xl"],
    fontWeight: type["--weight-medium"],
    lineHeight: "24px",
    color: color["--text-1"],
  },
  headAbout: { fontSize: type["--font-size-md"], lineHeight: "20px", color: color["--text-3"] },
  headSwitch: { marginRight: space["--space-16"] },
  error: { marginTop: space["--space-16"], marginInline: 0, marginBottom: 0, fontSize: type["--font-size-sm"], lineHeight: "20px", color: color["--danger"] },
  value: { flex: "none", fontSize: type["--font-size-xs"], color: color["--text-4"] },
  code: {
    flexBasis: "100%",
    minWidth: 0,
    boxSizing: "border-box",
    paddingBlock: space["--space-8"],
    paddingInline: space["--space-12"],
    borderRadius: radius["--radius-field"],
    backgroundColor: color["--bg-panel"],
    fontFamily: type["--mono"],
    fontSize: type["--font-size-xs"],
    lineHeight: "18px",
    color: color["--text-2"],
    overflowWrap: "anywhere",
  },
  fallback: { color: color["--text-3"] },
});
