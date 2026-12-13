// The Extensions tab, as VS Code's Extensions view ("we need an extension tab", "just clone their design", the user, 29
// Nov). The switch is VS Code's Enable and Disable, whether desk runs it ("a toggle for all extension that desk
// connects to it or not similar to vscode's", the user, 29 Nov); the list says nothing of how a program stands, which
// its status bar item shows ("on extension's listing, i don't think we should display status there"). A setting is
// drawn from its JSON Schema as VS Code's Settings draws one: a switch for a boolean, a menu for an enum, a text field
// for a string or a number, which shows the default dimmed while settings.json leaves it out, and a list as its items,
// to edit in settings.json.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { observer } from "mobx-react-lite";
import { useParams, useSearchParams } from "react-router";
import { reason } from "../api/http";
import { Go } from "../app/nav";
import { useSplash } from "../app/splash";
import { Bar, Scroll } from "../ui/Page";
import { Row, Switch, TextField } from "../settings/SettingsPage";
import { Switch as Toggle } from "../ui/Switch";
import { runCommand } from "../store/extensions";
import { ui } from "../store/ui";
import { GLYPH } from "../ui/icons";
import { openMenu, toggled } from "../ui/menu";
import { toast } from "../ui/toast";
import { Button } from "../ui/Button";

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
  mcp: { id: string; label: string; where: string | null; error: string | null }[];
  version: string | null;
  registry: { name: string; version: string; official: boolean } | null;
}

interface Entry {
  source: "desk" | "mcp";
  name: string;
  title: string;
  description: string;
  version: string;
  extension: string | null;
  official: boolean;
  remote: { type: string; url: string } | null;
  package: { registryType: string; identifier: string; version: string | null; transport: string } | null;
  repository: string | null;
  website: string | null;
  config: unknown;
  why: string | null;
  installed: string | null;
}

interface Found {
  desk: Entry[];
  mcp: Entry[];
  error: string | null;
}

interface Claude {
  name: string;
  type: string;
  where: string;
  by: "hand" | "registry" | "extension";
  registry: string | null;
  auth: "in" | "needed" | null;
}

interface Claudes {
  file: string;
  credentials: string;
  servers: Claude[];
}

interface Signing {
  name: string;
  connect: (name: string) => void;
  disconnect: (name: string) => void;
}

const REGISTRY = "registry:", CLAUDE = "claude:";
const KIND: Record<string, string> = { "streamable-http": "streamable HTTP", http: "streamable HTTP", sse: "SSE", stdio: "stdio" };
const RUNNER: Record<string, string> = { npm: "npx", pypi: "uvx", oci: "docker" };
const entryPath = (name: string) => `/extensions/${REGISTRY}${encodeURIComponent(name)}`;
const shortUrl = (url: string) => url.replace(/^https?:\/\//, "").replace(/\/$/, "");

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
  const { id = "" } = useParams();
  const [params, setParams] = useSearchParams();
  const q = params.get("q") ?? "";
  const keep = q ? `?q=${encodeURIComponent(q)}` : "";
  const [list, setList] = useState<Extension[] | null>(null);
  const [claude, setClaude] = useState<Claudes | null>(null);
  const [found, setFound] = useState<Found | null>(null);
  const [entry, setEntry] = useState<Entry | null>(null);
  const [busy, setBusy] = useState("");
  const [signing, setSigning] = useState("");
  const attempt = useRef(0);
  const loadClaude = () => fetch("/api/claude/servers").then(async (res) => (res.ok ? setClaude(await res.json()) : toast(await reason(res))), () => toast("desk did not answer"));
  useEffect(() => {
    fetch("/api/extensions").then(async (res) => (res.ok ? setList(await res.json()) : toast(await reason(res))), () => toast("desk did not answer"));
    void loadClaude();
  }, []);
  useEffect(() => {
    setFound(null);
    if (!q.trim()) return;
    const stop = new AbortController();
    const wait = setTimeout(() => {
      fetch(`/api/registry?q=${encodeURIComponent(q)}`, { signal: stop.signal })
        .then(async (res) => setFound(res.ok ? await res.json() : { desk: [], mcp: [], error: await reason(res) }), () => {});
    }, 250);
    return () => { clearTimeout(wait); stop.abort(); };
  }, [q]);
  const entryName = id.startsWith(REGISTRY) ? id.slice(REGISTRY.length) : null;
  useEffect(() => {
    setEntry(null);
    if (!entryName) return;
    let live = true;
    fetch(`/api/registry/server?name=${encodeURIComponent(entryName)}`).then(async (res) => {
      if (!live) return;
      if (res.ok) setEntry(await res.json());
      else toast(await reason(res));
    }, () => toast("desk did not answer"));
    return () => { live = false; };
  }, [entryName]);
  useSplash(!list || !claude);
  const picked = list?.find((e) => e.name === id);
  const open = picked ?? (id ? undefined : list?.[0]);
  const server = id.startsWith(CLAUDE) ? claude?.servers.find((c) => c.name === id.slice(CLAUDE.length)) : undefined;
  const label = open?.displayName ?? entry?.title ?? entryName ?? server?.name;
  useEffect(() => { document.title = `${label && id ? label : "Extensions"} · desk`; }, [label, id]);
  const took = (e: Extension | null) => e && setList((l) => l?.map((x) => (x.name === e.name ? e : x)) ?? l);
  const turn = async (e: Extension, on: boolean) => {
    took({ ...e, on });
    took((await send(`/api/extensions/${e.name}`, "PUT", { on })) ?? e);
  };
  const changed = (e: Entry) => {
    setEntry((cur) => (cur?.name === e.name ? e : cur));
    setFound((f) => f && { ...f, desk: f.desk.map((x) => (x.name === e.name ? e : x)), mcp: f.mcp.map((x) => (x.name === e.name ? e : x)) });
  };
  const connect = async (name: string) => {
    const mine = ++attempt.current, path = `/api/claude/servers/${encodeURIComponent(name)}/login`;
    const tab = window.open("", "_blank");
    if (tab) tab.opener = null;
    setSigning(name);
    const res = await fetch(path, { method: "POST" }).catch(() => null);
    if (!res?.ok) {
      tab?.close();
      setSigning("");
      return toast(res ? await reason(res) : "desk did not answer");
    }
    const { url } = (await res.json()) as { url: string };
    if (tab) tab.location.href = url;
    else window.open(url, "_blank", "noopener");
    const done = await fetch(path).catch(() => null);
    if (attempt.current !== mine) return;
    setSigning("");
    if (!done?.ok) return toast(done ? await reason(done) : "desk did not answer");
    setClaude((await done.json()) as Claudes);
  };
  const disconnect = async (name: string) => {
    attempt.current++;
    setSigning("");
    const res = await fetch(`/api/claude/servers/${encodeURIComponent(name)}/login`, { method: "DELETE" }).catch(() => null);
    if (!res?.ok) return toast(res ? await reason(res) : "desk did not answer");
    setClaude((await res.json()) as Claudes);
  };
  const sign: Signing = { name: signing, connect: (name) => void connect(name), disconnect: (name) => void disconnect(name) };
  const status = (c: Claude) => c.auth === "in" ? <span className="ext-installed">Connected</span>
    : c.auth !== "needed" ? undefined
    : signing === c.name ? <span className="ext-installed">Signing in…</span>
    : <Button type="button" size="sm" title={`Sign Claude Code in to ${c.name}`} onClick={() => void connect(c.name)}>Connect</Button>;
  const install = async (e: Entry) => {
    setBusy(e.name);
    const res = await fetch("/api/registry/install", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: e.name }) }).catch(() => null);
    setBusy("");
    if (!res?.ok) return toast(res ? await reason(res) : "desk did not answer");
    changed((await res.json()) as Entry);
    await loadClaude();
  };
  const uninstall = async (e: Entry) => {
    if (!e.installed) return;
    setBusy(e.name);
    const res = await fetch(`/api/claude/servers/${encodeURIComponent(e.installed)}`, { method: "DELETE" }).catch(() => null);
    setBusy("");
    if (!res?.ok) return toast(res ? await reason(res) : "desk did not answer");
    setClaude((await res.json()) as Claudes);
    changed({ ...e, installed: null });
  };
  const act = (e: Entry, small: boolean) => e.installed
    ? small ? <span className="ext-installed">Installed</span> : <Button type="button" disabled={busy === e.name} onClick={() => void uninstall(e)}>Uninstall</Button>
    : <Button type="button" variant={small ? "default" : "primary"} size={small ? "sm" : "md"} disabled={!e.config || busy === e.name} title={e.why ?? `Add ${e.title} to Claude Code`} onClick={() => void install(e)}>Install</Button>;
  const installed = claude?.servers.filter((c) => c.by === "registry") ?? [];
  const hand = claude?.servers.filter((c) => c.by === "hand") ?? [];
  const local = (e: Entry) => list?.find((x) => x.name === e.extension);
  return (
    <>
      <Bar split
        crumb={<>
          <span className="ext-bar-head"><Go className="ext-bar-name" to={`/extensions${keep}`}>Extensions</Go></span>
          {label && <span className={`ext-crumb${id ? "" : " unpicked"}`}><span className="sep">›</span><span>{label}</span></span>}
        </>}
        tools={picked ? <span className="ext-bar-switch" title={`desk runs ${picked.displayName}`}><Toggle id={`ext-bar-${picked.name}`} on={picked.on} change={(on) => void turn(picked, on)} /></span>
          : entry && !entry.extension ? act(entry, false) : null}
      />
      <Scroll clip={Boolean(list && claude)}>
        {list && claude && (
          <div className={`ext-split${id ? " picked" : ""}`}>
            <div className="ext-list">
              <label className="ext-search">
                {GLYPH.search}
                <input type="text" placeholder="Search extensions and MCP servers" aria-label="Search extensions and MCP servers" autoComplete="off" spellCheck={false}
                  value={q} onChange={(m) => setParams(m.target.value ? { q: m.target.value } : {}, { replace: true })} />
              </label>
              {q ? (
                <>
                  {found && found.desk.length > 0 && <Section title="From desk’s registry">
                    {found.desk.map((d) => {
                      const e = local(d);
                      if (e) return <ExtensionRow key={e.name} e={e} to={`/extensions/${e.name}${keep}`} open={e.name === open?.name && Boolean(id)} turn={(on) => void turn(e, on)} />;
                      return d.extension ? null : <ServerRow key={d.name} title={d.title} about={d.description} to={`${entryPath(d.name)}${keep}`} open={d.name === entryName} act={act(d, true)} />;
                    })}
                  </Section>}
                  <Section title="From the MCP Registry" about={!found ? "searching registry.modelcontextprotocol.io" : found.error ?? "registry.modelcontextprotocol.io"}>
                    {found && !found.error && found.mcp.length === 0 && <p className="ext-empty">No server there matches {q}.</p>}
                    {found?.mcp.map((e) => (
                      <ServerRow key={e.name} title={e.title} about={e.description} to={`${entryPath(e.name)}${keep}`} open={e.name === entryName} act={act(e, true)} />
                    ))}
                  </Section>
                </>
              ) : (
                <>
                  <Section title="Installed">
                    {list.map((e) => <ExtensionRow key={e.name} e={e} to={`/extensions/${e.name}`} open={e.name === open?.name} turn={(on) => void turn(e, on)} />)}
                    {installed.map((c) => (
                      <ServerRow key={c.name} title={c.name} about={`${c.registry} · ${c.where}`} to={entryPath(c.registry!)} open={c.registry === entryName} act={status(c)} />
                    ))}
                  </Section>
                  {hand.length > 0 && <Section title="MCP servers" about={`added by hand, in ${claude.file}`}>
                    {hand.map((c) => (
                      <ServerRow key={c.name} title={c.name} about={`${c.type}  ${c.where}`} to={`/extensions/${CLAUDE}${c.name}`} open={c.name === server?.name} act={status(c)} />
                    ))}
                  </Section>}
                </>
              )}
            </div>
            <div className="ext-open">
              {open && <Detail key={open.name} e={open} took={took} />}
              {entry && <EntryDetail key={entry.name} e={entry} claude={claude} sign={sign} />}
              {server && <ClaudeDetail key={server.name} c={server} claude={claude} sign={sign} />}
            </div>
          </div>
        )}
      </Scroll>
    </>
  );
}

function Section({ title, about, children }: { title: string; about?: string; children: ReactNode }) {
  return (
    <section className="ext-section">
      <h3>{title}{about && <span>{about}</span>}</h3>
      {children}
    </section>
  );
}

function ServerRow({ title, about, to, open, act }: { title: string; about: string; to: string; open: boolean; act?: ReactNode }) {
  return (
    <div className={`ext-slot${act ? " wide" : ""}`}>
      <Go className={`item ext-row${open ? " selected-ext" : ""}`} to={to}>
        <span className="ext-tile">{GLYPH.server}</span>
        <span className="ext-lines"><span className="ext-name">{title}</span><span className="ext-about">{about}</span></span>
      </Go>
      {act && <span className="ext-switch">{act}</span>}
    </div>
  );
}

function Head({ icon, html, title, children }: { icon?: ReactNode; html?: string | null; title: string; children: ReactNode }) {
  return (
    <div className="ext-head">
      {html ? <span className="ext-tile" dangerouslySetInnerHTML={{ __html: html }} /> : <span className="ext-tile">{icon}</span>}
      <span className="ext-lines"><span className="ext-head-name">{title}</span><span className="ext-head-line">{children}</span></span>
    </div>
  );
}

function EntryDetail({ e, claude, sign }: { e: Entry; claude: Claudes; sign: Signing }) {
  const file = claude.file, c = claude.servers.find((s) => s.name === e.installed);
  return (
    <div className="ext-detail">
      <Head icon={GLYPH.server} title={e.title}>{e.name} · {e.source === "desk" ? "from desk’s registry" : "from the MCP Registry, not reviewed by desk"} · {e.version}</Head>
      {e.description && <p className="ext-lead">{e.description}</p>}
      <Group title="Server" about={e.installed ? `Installed as ${e.installed}, in ${file}` : e.why ?? `Install adds it to Claude Code, in ${file}`}>
        {e.remote && <Row id="ext-remote" title="Remote" about={KIND[e.remote.type] ?? e.remote.type}><span className="ext-mono">{e.remote.url}</span></Row>}
        {e.package && (
          <Row id="ext-package" title="Package" about={`${e.package.registryType}${RUNNER[e.package.registryType] ? `, run with ${RUNNER[e.package.registryType]}` : ""} over ${KIND[e.package.transport] ?? e.package.transport}`}>
            <span className="ext-mono">{e.package.identifier}</span>
          </Row>
        )}
      </Group>
      {c && <SignIn c={c} title={e.title} file={claude.credentials} sign={sign} />}
      <ServerTools name={e.installed} where={e.remote ? shortUrl(e.remote.url) : ""} auth={c?.auth ?? null} />
      {(e.repository || e.website) && (
        <Group title="Links" about="">
          {e.repository && <Row id="ext-repository" title="Repository"><a className="ext-link" href={e.repository} target="_blank" rel="noreferrer">{shortUrl(e.repository)}</a></Row>}
          {e.website && <Row id="ext-website" title="Website"><a className="ext-link" href={e.website} target="_blank" rel="noreferrer">{shortUrl(e.website)}</a></Row>}
        </Group>
      )}
    </div>
  );
}

function ClaudeDetail({ c, claude, sign }: { c: Claude; claude: Claudes; sign: Signing }) {
  const file = claude.file;
  return (
    <div className="ext-detail">
      <Head icon={GLYPH.server} title={c.name}>Added by hand, in {file}</Head>
      <p className="ext-lead">desk leaves a server you added yourself as it is.</p>
      <Group title="Server" about={`in ${file}`}>
        <Row id="ext-claude-server" title={c.type === "stdio" ? "Command" : "Remote"} about={KIND[c.type] ?? c.type}><span className="ext-mono">{c.where}</span></Row>
      </Group>
      <SignIn c={c} title={c.name} file={claude.credentials} sign={sign} />
      <ServerTools name={c.name} where={c.where} auth={c.auth} />
    </div>
  );
}

function SignIn({ c, title, file, sign }: { c: Claude; title: string; file: string; sign: Signing }) {
  if (!c.auth) return null;
  const about = c.auth === "in" ? "Signed in. Disconnect signs Claude Code out"
    : sign.name === c.name ? "Waiting for the sign-in in the other tab"
    : `Not signed in. Connect opens ${title}’s sign-in in a new tab`;
  return (
    <Group title="Sign-in" about={`kept by Claude Code, in ${file}`}>
      <Row id="ext-sign-in" title={`${title} account`} about={about}>
        {c.auth === "in"
          ? <button id="ext-sign-in" type="button" onClick={() => sign.disconnect(c.name)}>Disconnect</button>
          : <Button id="ext-sign-in" type="button" variant="primary" onClick={() => sign.connect(c.name)}>Connect</Button>}
      </Row>
    </Group>
  );
}

function ServerTools({ name, where, auth }: { name: string | null; where: string; auth: Claude["auth"] }) {
  const [got, setGot] = useState<{ tools?: { name: string; description: string }[] | null; error?: string } | null>(null);
  useEffect(() => {
    setGot(null);
    if (!name || auth === "needed") return;
    let live = true;
    fetch(`/api/claude/servers/${encodeURIComponent(name)}/tools`).then((res) => (res.ok ? res.json() : null)).then((g) => live && setGot(g), () => {});
    return () => { live = false; };
  }, [name, auth]);
  const about = !name ? "listed once Claude connects to it" : auth === "needed" ? "listed once you sign in" : !got ? "" : got.error ?? (got.tools ? `${got.tools.length}, from ${where}` : "listed once Claude runs it");
  return (
    <Group title="Tools" about={about}>
      {got?.tools?.map((t) => (
        <li key={t.name} className="ext-tool"><span className="ext-tool-name">{t.name}</span><span className="ext-tool-about">{t.description}</span></li>
      ))}
    </Group>
  );
}

const ExtensionRow = observer(function ExtensionRow({ e, to, open, turn }: { e: Extension; to: string; open: boolean; turn: (on: boolean) => void }) {
  return (
    <div className={`ext-slot${e.on ? "" : " off"}`}>
      <Go className={`item ext-row${open ? " selected-ext" : ""}${ui.focused === e.name ? " focus" : ""}`} to={to} data-key={e.name}
        onMouseMove={() => { if (ui.focused !== e.name) ui.focus(e.name, true); }}>
        <span className="ext-tile" dangerouslySetInnerHTML={{ __html: e.icon ?? "" }} />
        <span className="ext-lines"><span className="ext-name">{e.displayName}</span><span className="ext-about">{e.description}</span></span>
      </Go>
      <span className="ext-switch" title={`desk runs ${e.displayName}`}><Toggle id={`ext-${e.name}`} on={e.on} change={turn} /></span>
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
      <Head html={e.icon} title={e.displayName}>
        {e.registry?.official && GLYPH.badge}
        {e.registry ? `${e.registry.official ? "Official, from" : "From"} desk’s registry` : "In desk’s extensions folder"}{e.version && ` · ${e.version}`}
      </Head>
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
      : m.error ?? got?.error ?? (got?.tools ? `${got.tools.length}, from ${m.where}` : m.where ? `from ${m.where}` : "");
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
