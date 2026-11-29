// The Extensions tab, as VS Code's Extensions view ("we need an extension tab", "just clone their design", the user, 29
// Nov), drawn as Linear's Integrations: each extension a card of its icon, its name, its switch and its description, and
// its own page, the same head over its settings and its commands, all read from its manifest (the server's
// extensions.ts). The switch is VS Code's Enable and Disable, whether desk runs it ("a toggle for all extension that desk
// connects to it or not similar to vscode's", the user, 29 Nov); the list says nothing of how a program stands, which
// its status bar item shows ("on extension's listing, i don't think we should display status there"). A setting is
// drawn from its JSON Schema as VS Code's Settings draws one: a switch for a boolean, a menu for an enum, a text field
// for a string or a number, which shows the default dimmed while settings.json leaves it out, and a list as its items,
// to edit in settings.json.
import { useEffect, useState, type MouseEvent } from "react";
import { useParams } from "react-router";
import { reason } from "../api/http";
import { go, Go } from "../app/nav";
import { useSplash } from "../app/splash";
import { Bar } from "../frame/Bar";
import { Row, Section, Switch, TextField } from "../settings/SettingsPage";
import { runCommand } from "../store/extensions";
import { openMenu, toggled } from "../ui/menu";
import { toast } from "../ui/toast";

interface Setting {
  key: string;
  type?: string | string[];
  default?: unknown;
  description?: string;
  enum?: unknown[];
  enumDescriptions?: string[];
  value: unknown; // what it holds: settings.json's, else its default
  set: boolean; // settings.json holds it
}

interface Extension {
  name: string;
  displayName: string;
  description: string;
  on: boolean;
  icon: string | null; // its manifest's SVG, drawn in currentColor
  file: string; // the settings.json it is set in
  settings: Setting[];
  commands: { command: string; title: string; category?: string }[];
}

// A setting's name as VS Code's Settings shows it, from its key's last part: "pool.idleStop" is "Idle stop".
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
  const { id } = useParams();
  const [list, setList] = useState<Extension[] | null>(null);
  useEffect(() => {
    fetch("/api/extensions").then(async (res) => (res.ok ? setList(await res.json()) : toast(await reason(res))), () => toast("desk did not answer"));
  }, []);
  useSplash(!list);
  const open = list?.find((e) => e.name === id);
  useEffect(() => { document.title = `${open?.displayName ?? "Extensions"} · desk`; }, [open]);
  const took = (e: Extension | null) => e && setList((l) => l?.map((x) => (x.name === e.name ? e : x)) ?? l);
  const turn = async (e: Extension, on: boolean) => {
    took({ ...e, on });
    took((await send(`/api/extensions/${e.name}`, "PUT", { on })) ?? e);
  };
  return (
    <>
      <Bar crumb={open
        ? <><Go to="/extensions">Extensions</Go><span className="sep">›</span><span>{open.displayName}</span></>
        : <span className="bar-title">Extensions</span>} />
      <div className="scroll">
        {list && (open
          ? <Page e={open} turn={(on) => void turn(open, on)} took={took} />
          : <Cards list={list} turn={(e, on) => void turn(e, on)} />)}
      </div>
    </>
  );
}

function Tile({ e, big }: { e: Extension; big?: boolean }) {
  return <span className={`ext-tile${big ? " big" : ""}`} dangerouslySetInnerHTML={{ __html: e.icon ?? "" }} />;
}

function Cards({ list, turn }: { list: Extension[]; turn: (e: Extension, on: boolean) => void }) {
  return (
    <div className="settings">
      <h1>Extensions</h1>
      <p className="set-lead">Programs on this machine that desk connects to</p>
      <div className="ext-grid">
        {list.map((e) => (
          <div key={e.name} className={`ext-card${e.on ? "" : " off"}`} role="link" tabIndex={0} onClick={() => go(`/extensions/${e.name}`)}
            onKeyDown={(k) => { if (k.key === "Enter" && k.target === k.currentTarget) go(`/extensions/${e.name}`); }}>
            <span className="ext-top">
              <Tile e={e} />
              <span className="ext-name">{e.displayName}</span>
              <span className="ext-switch" onClick={(m: MouseEvent) => m.stopPropagation()} title={`desk runs ${e.displayName}`}>
                <Switch id={`ext-${e.name}`} on={e.on} change={(on) => turn(e, on)} />
              </span>
            </span>
            <span className="ext-about">{e.description}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function Page({ e, turn, took }: { e: Extension; turn: (on: boolean) => void; took: (e: Extension | null) => void }) {
  const save = async (key: string, value: unknown) => {
    const next = await send(`/api/extensions/${e.name}/settings`, "PATCH", { [key]: value });
    took(next);
    return next !== null;
  };
  return (
    <div className={`settings ext-page${e.on ? "" : " off"}`}>
      <div className="ext-head">
        <Tile e={e} big />
        <div className="ext-words"><div className="ext-title">{e.displayName}</div><div className="ext-lead">{e.description}</div></div>
        <span className="ext-switch" title={`desk runs ${e.displayName}`}><Switch id={`ext-${e.name}`} on={e.on} change={turn} /></span>
      </div>
      {e.settings.length > 0 && (
        <Section title="Settings" about={`Kept in ${e.file}, beside desk's own`}>
          {e.settings.map((s) => <SettingRow key={s.key} s={s} file={e.file} save={save} />)}
        </Section>
      )}
      {e.commands.length > 0 && (
        <Section title="Commands" about="Also in the command menu, Ctrl K">
          {e.commands.map((c) => (
            <Row key={c.command} id={c.command} title={c.title} about={c.command}>
              <button id={c.command} type="button" className="set-pick" disabled={!e.on} onClick={() => void runCommand(c.command)}>Run</button>
            </Row>
          ))}
        </Section>
      )}
    </div>
  );
}

function SettingRow({ s, file, save }: { s: Setting; file: string; save: (key: string, value: unknown) => Promise<boolean> }) {
  const type = [s.type ?? typeof s.default].flat()[0];
  const id = s.key;
  if (type === "boolean") return <Row id={id} title={titleOf(s.key)} about={s.description}><Switch id={id} on={s.value === true} change={(on) => void save(s.key, on)} /></Row>;
  if (s.enum) return (
    <Row id={id} title={titleOf(s.key)} about={s.description}>
      <button id={id} type="button" className="set-pick" onClick={(m) => {
        if (toggled(m.currentTarget)) return;
        openMenu({ anchor: m.currentTarget, items: () => s.enum!.map((v, n) => ({ label: String(v), hint: s.enumDescriptions?.[n], current: v === s.value, run: () => save(s.key, v) })) });
      }}>{String(s.value)}</button>
    </Row>
  );
  if (type === "array" || type === "object") return (
    <>
      <Row id={id} title={titleOf(s.key)} about={s.description}><span className="ext-value">Edit in {file.split("/").pop()}</span></Row>
      {[s.value].flat().map((item, n) => <li key={n} className={`set-row ext-item${s.set ? "" : " fallback"}`}>{JSON.stringify(item)}</li>)}
    </>
  );
  // A number field sends a number. The default typed in takes the setting out of settings.json, as desk's own.
  const number = type === "number" || type === "integer";
  return (
    <Row id={id} title={titleOf(s.key)} about={s.description}>
      <span className="ext-field">
        <TextField id={id} value={s.set ? String(s.value) : ""} placeholder={String(s.default ?? "")}
          save={(typed) => save(s.key, number ? (Number.isNaN(Number(typed)) ? typed : Number(typed)) : typed)} />
      </span>
    </Row>
  );
}
