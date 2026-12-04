// The Extensions tab, as VS Code's Extensions view ("we need an extension tab", "just clone their design", the user, 29
// Nov). The switch is VS Code's Enable and Disable, whether desk runs it ("a toggle for all extension that desk
// connects to it or not similar to vscode's", the user, 29 Nov); the list says nothing of how a program stands, which
// its status bar item shows ("on extension's listing, i don't think we should display status there"). A setting is
// drawn from its JSON Schema as VS Code's Settings draws one: a switch for a boolean, a menu for an enum, a text field
// for a string or a number, which shows the default dimmed while settings.json leaves it out, and a list as its items,
// to edit in settings.json.
import { useEffect, useState, type ReactNode } from "react";
import { observer } from "mobx-react-lite";
import { useParams } from "react-router";
import { reason } from "../api/http";
import { Go } from "../app/nav";
import { useSplash } from "../app/splash";
import { Bar } from "../frame/Bar";
import { Row, Switch, TextField } from "../settings/SettingsPage";
import { runCommand } from "../store/extensions";
import { ui } from "../store/ui";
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
  mcp: { id: string; label: string; url: string | null; error: string | null }[];
}

interface Listed {
  id: string;
  tools?: { name: string; description: string }[];
  error?: string;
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
  const picked = list?.find((e) => e.name === id);
  const open = picked ?? list?.[0];
  useEffect(() => { document.title = `${picked?.displayName ?? "Extensions"} · desk`; }, [picked]);
  const took = (e: Extension | null) => e && setList((l) => l?.map((x) => (x.name === e.name ? e : x)) ?? l);
  const turn = async (e: Extension, on: boolean) => {
    took({ ...e, on });
    took((await send(`/api/extensions/${e.name}`, "PUT", { on })) ?? e);
  };
  return (
    <>
      <Bar
        crumb={<>
          <span className="ext-bar-head"><Go className="ext-bar-name" to="/extensions">Extensions</Go></span>
          {open && <span className={`ext-crumb${picked ? "" : " unpicked"}`}><span className="sep">›</span><span>{open.displayName}</span></span>}
        </>}
        tools={picked && <span className="ext-bar-switch" title={`desk runs ${picked.displayName}`}><Switch id={`ext-bar-${picked.name}`} on={picked.on} change={(on) => void turn(picked, on)} /></span>}
      />
      <div className="scroll">
        {list && (
          <div className={`ext-split${picked ? " picked" : ""}`}>
            <div className="ext-list">
              {list.map((e) => <ExtensionRow key={e.name} e={e} open={e.name === open?.name} turn={(on) => void turn(e, on)} />)}
            </div>
            <div className="ext-open">{open && <Detail key={open.name} e={open} took={took} />}</div>
          </div>
        )}
      </div>
    </>
  );
}

const ExtensionRow = observer(function ExtensionRow({ e, open, turn }: { e: Extension; open: boolean; turn: (on: boolean) => void }) {
  return (
    <div className={`ext-slot${e.on ? "" : " off"}`}>
      <Go className={`item ext-row${open ? " selected-ext" : ""}${ui.focused === e.name ? " focus" : ""}`} to={`/extensions/${e.name}`} data-key={e.name}
        onMouseMove={() => { if (ui.focused !== e.name) ui.focus(e.name, true); }}>
        <span className="ext-tile" dangerouslySetInnerHTML={{ __html: e.icon ?? "" }} />
        <span className="ext-lines"><span className="ext-name">{e.displayName}</span><span className="ext-about">{e.description}</span></span>
      </Go>
      <span className="ext-switch" title={`desk runs ${e.displayName}`}><Switch id={`ext-${e.name}`} on={e.on} change={turn} /></span>
    </div>
  );
});

function Group({ title, about, children }: { title: string; about: string; children: ReactNode }) {
  return (
    <section className="ext-group">
      <h3>{title}<span>{about}</span></h3>
      <ul className="ext-rows">{children}</ul>
    </section>
  );
}

function Detail({ e, took }: { e: Extension; took: (e: Extension | null) => void }) {
  const save = async (key: string, value: unknown) => {
    const next = await send(`/api/extensions/${e.name}/settings`, "PATCH", { [key]: value });
    took(next);
    return next !== null;
  };
  return (
    <div className="ext-detail">
      <p className="ext-lead">{e.description}</p>
      {e.mcp.length > 0 && <Tools e={e} />}
      {e.settings.length > 0 && (
        <Group title="Settings" about={`in ${e.file}`}>
          {e.settings.map((s) => <SettingRow key={s.key} s={s} file={e.file} save={save} />)}
        </Group>
      )}
      {e.commands.length > 0 && (
        <Group title="Commands" about="also in the command menu, Ctrl K">
          {e.commands.map((c) => (
            <Row key={c.command} id={c.command} title={c.title} about={c.command}>
              <button id={c.command} type="button" className="set-pick" disabled={!e.on} onClick={() => void runCommand(c.command)}>Run</button>
            </Row>
          ))}
        </Group>
      )}
    </div>
  );
}

function Tools({ e }: { e: Extension }) {
  const [listed, setListed] = useState<Listed[] | null>(null);
  useEffect(() => {
    setListed(null);
    if (!e.on) return;
    let live = true;
    fetch(`/api/extensions/${e.name}/tools`).then((res) => (res.ok ? res.json() : null)).then((l: Listed[] | null) => live && setListed(l), () => {});
    return () => { live = false; };
  }, [e.name, e.on]);
  return e.mcp.map((m) => {
    const got = listed?.find((l) => l.id === m.id);
    const about = !e.on ? "listed once desk runs it"
      : m.error ?? got?.error ?? (got?.tools ? `${got.tools.length}, from ${m.url}` : m.url ? `from ${m.url}` : "");
    return (
      <Group key={m.id} title="Tools" about={about}>
        {got?.tools?.map((t) => (
          <li key={t.name} className="ext-tool"><span className="ext-tool-name">{t.name}</span><span className="ext-tool-about">{t.description}</span></li>
        ))}
      </Group>
    );
  });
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
    <Row id={id} title={titleOf(s.key)} about={s.description}>
      <span className="ext-value">Edit in {file.split("/").pop()}</span>
      <div className={`ext-code${s.set ? "" : " fallback"}`}>
        {[s.value].flat().map((item, n) => <div key={n}>{JSON.stringify(item, null, 1).replace(/\n\s*/g, " ")}</div>)}
      </div>
    </Row>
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
