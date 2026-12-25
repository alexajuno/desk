// The Extensions tab, as VS Code's Extensions view ("we need an extension tab", "just clone their design", the user, 29
// Nov). The switch is VS Code's Enable and Disable, whether desk runs it ("a toggle for all extension that desk
// connects to it or not similar to vscode's", the user, 29 Nov); the list says nothing of how a program stands, which
// its status bar item shows ("on extension's listing, i don't think we should display status there"). A setting is
// drawn from its JSON Schema as VS Code's Settings draws one: a switch for a boolean, a menu for an enum, a text field
// for a string or a number, which shows the default dimmed while settings.json leaves it out, and a list as its items,
// to edit in settings.json.
import * as stylex from "@stylexjs/stylex";
import { cloneElement, useEffect, useRef, useState, type ReactNode } from "react";
import { observer } from "mobx-react-lite";
import { useParams, useSearchParams } from "react-router";
import { Button, SettingPick, Switch as Toggle } from "luic";
import { reason } from "../api/http";
import { Go } from "../app/nav";
import { useSplash } from "../app/splash";
import { BarApps } from "../frame/Apps";
import { Bar, BarSep, Scroll } from "../ui/Page";
import { Row, Switch, TextField } from "../settings/SettingsPage";
import { runCommand } from "../store/extensions";
import { ui } from "../store/ui";
import { GLYPH } from "../ui/icons";
import { openMenu, toggled } from "../ui/menu";
import { toast } from "luic";
import { sx } from "../ui/sx";
import { TextField as SearchField } from "luic";
import { color, part, radius, space, type } from "../ui/tokens.stylex";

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
  optional: boolean;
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
  const status = (c: Claude) => c.auth === "in" ? <span {...stylex.props(x.quiet)}>Connected</span>
    : c.auth !== "needed" ? undefined
    : signing === c.name ? <span {...stylex.props(x.quiet)}>Signing in…</span>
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
  const put = (e: Extension, small: boolean) => e.on
    ? <Button type="button" size={small ? "sm" : "md"} title="Its data stays" onClick={() => void turn(e, false)}>Uninstall</Button>
    : <Button type="button" variant={small ? "default" : "primary"} size={small ? "sm" : "md"} onClick={() => void turn(e, true)}>Install</Button>;
  const waits = list?.filter((e) => e.optional && !e.on) ?? [];
  const act = (e: Entry, small: boolean) => e.installed
    ? small ? <span {...stylex.props(x.quiet)}>Installed</span> : <Button type="button" disabled={busy === e.name} onClick={() => void uninstall(e)}>Uninstall</Button>
    : <Button type="button" variant={small ? "default" : "primary"} size={small ? "sm" : "md"} disabled={!e.config || busy === e.name} title={e.why ?? `Add ${e.title} to Claude Code`} onClick={() => void install(e)}>Install</Button>;
  const installed = claude?.servers.filter((c) => c.by === "registry") ?? [];
  const hand = claude?.servers.filter((c) => c.by === "hand") ?? [];
  const local = (e: Entry) => list?.find((x) => x.name === e.extension);
  return (
    <>
      <Bar split
        crumb={<>
          {!id && <BarApps />}
          <span {...stylex.props(x.barHead)}><Go {...stylex.props(x.barName)} to={`/extensions${keep}`}>Extensions</Go></span>
          {label && <span {...stylex.props(x.crumb, !id && x.unpicked)}><BarSep xstyle={x.sep} /><span>{label}</span></span>}
        </>}
        tools={picked?.optional ? put(picked, false) : picked ? <span {...stylex.props(x.barSwitch)} title={`desk runs ${picked.displayName}`}><Toggle id={`ext-bar-${picked.name}`} on={picked.on} change={(on) => void turn(picked, on)} /></span>
          : entry && !entry.extension ? act(entry, false) : null}
      />
      <Scroll clip={Boolean(list && claude)}>
        {list && claude && (
          <div {...stylex.props(x.split)}>
            <div {...stylex.props(x.list, Boolean(id) && x.away)}>
              <label {...stylex.props(x.search)}>
                {cloneElement(GLYPH.search, sx("glyph", x.searchIcon))}
                <SearchField xstyle={x.searchField} placeholder="Search extensions and MCP servers" aria-label="Search extensions and MCP servers" autoComplete="off" spellCheck={false}
                  value={q} onChange={(m) => setParams(m.target.value ? { q: m.target.value } : {}, { replace: true })} />
              </label>
              {q ? (
                <>
                  {found && found.desk.length > 0 && <Section title="From desk’s registry">
                    {found.desk.map((d) => {
                      const e = local(d);
                      if (e) return <ExtensionRow key={e.name} e={e} to={`/extensions/${e.name}${keep}`} open={e.name === open?.name && Boolean(id)} picked turn={(on) => void turn(e, on)} act={e.optional && put(e, true)} />;
                      return d.extension ? null : <ServerRow key={d.name} title={d.title} about={d.description} to={`${entryPath(d.name)}${keep}`} open={d.name === entryName} act={act(d, true)} />;
                    })}
                  </Section>}
                  <Section title="From the MCP Registry" about={!found ? "searching registry.modelcontextprotocol.io" : found.error ?? "registry.modelcontextprotocol.io"}>
                    {found && !found.error && found.mcp.length === 0 && <p {...stylex.props(x.empty)}>No server there matches {q}.</p>}
                    {found?.mcp.map((e) => (
                      <ServerRow key={e.name} title={e.title} about={e.description} to={`${entryPath(e.name)}${keep}`} open={e.name === entryName} act={act(e, true)} />
                    ))}
                  </Section>
                </>
              ) : (
                <>
                  <Section title="Installed">
                    {list.filter((e) => !waits.includes(e)).map((e) => <ExtensionRow key={e.name} e={e} to={`/extensions/${e.name}`} open={e.name === open?.name} picked={Boolean(id)} turn={(on) => void turn(e, on)} act={e.optional && put(e, true)} />)}
                    {installed.map((c) => (
                      <ServerRow key={c.name} title={c.name} about={`${c.registry} · ${c.where}`} to={entryPath(c.registry!)} open={c.registry === entryName} act={status(c)} />
                    ))}
                  </Section>
                  {waits.length > 0 && <Section title="Not installed">
                    {waits.map((e) => <ExtensionRow key={e.name} e={e} to={`/extensions/${e.name}`} open={e.name === open?.name} picked={Boolean(id)} act={put(e, true)} />)}
                  </Section>}
                  {hand.length > 0 && <Section title="MCP servers" about={`added by hand, in ${claude.file}`}>
                    {hand.map((c) => (
                      <ServerRow key={c.name} title={c.name} about={`${c.type}  ${c.where}`} to={`/extensions/${CLAUDE}${c.name}`} open={c.name === server?.name} act={status(c)} />
                    ))}
                  </Section>}
                </>
              )}
            </div>
            <div {...stylex.props(x.open, !id && x.away)}>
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
    <section>
      <h3 {...stylex.props(x.sectionHead)}>{title}{about && <span {...stylex.props(x.sectionAbout)}>{about}</span>}</h3>
      {children}
    </section>
  );
}

function ServerRow({ title, about, to, open, act }: { title: string; about: string; to: string; open: boolean; act?: ReactNode }) {
  return (
    <div {...stylex.props(x.slot, stylex.defaultMarker())}>
      <Go {...sx("item", x.row, Boolean(act) && x.rowWide, open && x.selected)} to={to}>
        <span {...sx("ext-tile", x.tile)}>{GLYPH.server}</span>
        <span {...stylex.props(x.lines)}><span {...stylex.props(x.name)}>{title}</span><span {...stylex.props(x.about)}>{about}</span></span>
      </Go>
      {act && <span {...stylex.props(x.switch)}>{act}</span>}
    </div>
  );
}

function Head({ icon, html, title, children }: { icon?: ReactNode; html?: string | null; title: string; children: ReactNode }) {
  return (
    <div {...stylex.props(x.head)}>
      {html ? <span {...sx("ext-tile", x.tile, x.bigTile)} dangerouslySetInnerHTML={{ __html: html }} /> : <span {...sx("ext-tile", x.tile, x.bigTile)}>{icon}</span>}
      <span {...stylex.props(x.lines)}><span {...stylex.props(x.headName)}>{title}</span><span {...stylex.props(x.headLine)}>{children}</span></span>
    </div>
  );
}

function EntryDetail({ e, claude, sign }: { e: Entry; claude: Claudes; sign: Signing }) {
  const file = claude.file, c = claude.servers.find((s) => s.name === e.installed);
  return (
    <div {...stylex.props(x.detail)}>
      <Head icon={GLYPH.server} title={e.title}>{e.name} · {e.source === "desk" ? "from desk’s registry" : "from the MCP Registry, not reviewed by desk"} · {e.version}</Head>
      {e.description && <p {...stylex.props(x.lead)}>{e.description}</p>}
      <Group title="Server" about={e.installed ? `Installed as ${e.installed}, in ${file}` : e.why ?? `Install adds it to Claude Code, in ${file}`}>
        {e.remote && <Row flat id="ext-remote" title="Remote" about={KIND[e.remote.type] ?? e.remote.type}><span {...stylex.props(x.mono)}>{e.remote.url}</span></Row>}
        {e.package && (
          <Row flat id="ext-package" title="Package" about={`${e.package.registryType}${RUNNER[e.package.registryType] ? `, run with ${RUNNER[e.package.registryType]}` : ""} over ${KIND[e.package.transport] ?? e.package.transport}`}>
            <span {...stylex.props(x.mono)}>{e.package.identifier}</span>
          </Row>
        )}
      </Group>
      {c && <SignIn c={c} title={e.title} file={claude.credentials} sign={sign} />}
      <ServerTools name={e.installed} where={e.remote ? shortUrl(e.remote.url) : ""} auth={c?.auth ?? null} />
      {(e.repository || e.website) && (
        <Group title="Links" about="">
          {e.repository && <Row flat id="ext-repository" title="Repository"><a {...stylex.props(x.link)} href={e.repository} target="_blank" rel="noreferrer">{shortUrl(e.repository)}</a></Row>}
          {e.website && <Row flat id="ext-website" title="Website"><a {...stylex.props(x.link)} href={e.website} target="_blank" rel="noreferrer">{shortUrl(e.website)}</a></Row>}
        </Group>
      )}
    </div>
  );
}

function ClaudeDetail({ c, claude, sign }: { c: Claude; claude: Claudes; sign: Signing }) {
  const file = claude.file;
  return (
    <div {...stylex.props(x.detail)}>
      <Head icon={GLYPH.server} title={c.name}>Added by hand, in {file}</Head>
      <p {...stylex.props(x.lead)}>desk leaves a server you added yourself as it is.</p>
      <Group title="Server" about={`in ${file}`}>
        <Row flat id="ext-claude-server" title={c.type === "stdio" ? "Command" : "Remote"} about={KIND[c.type] ?? c.type}><span {...stylex.props(x.mono)}>{c.where}</span></Row>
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
      <Row flat id="ext-sign-in" title={`${title} account`} about={about}>
        {c.auth === "in"
          ? <Button id="ext-sign-in" type="button" onClick={() => sign.disconnect(c.name)}>Disconnect</Button>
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
        <li key={t.name} {...stylex.props(x.tool)}><span {...stylex.props(x.toolName)}>{t.name}</span><span {...stylex.props(x.toolAbout)}>{t.description}</span></li>
      ))}
    </Group>
  );
}

const ExtensionRow = observer(function ExtensionRow({ e, to, open, picked, turn, act }: { e: Extension; to: string; open: boolean; picked: boolean; turn?: (on: boolean) => void; act?: ReactNode }) {
  return (
    <div {...stylex.props(x.slot, stylex.defaultMarker())}>
      <Go {...sx("item", x.row, ui.focused === e.name && x.focus, open && (picked ? x.selected : x.selectedWide))} to={to} data-key={e.name}
        onMouseMove={() => { if (ui.focused !== e.name) ui.focus(e.name, true); }}>
        <span {...sx("ext-tile", x.tile, !e.on && x.offText)} dangerouslySetInnerHTML={{ __html: e.icon ?? "" }} />
        <span {...stylex.props(x.lines)}><span {...stylex.props(x.name, !e.on && x.offName)}>{e.displayName}</span><span {...stylex.props(x.about, !e.on && x.offText)}>{e.description}</span></span>
      </Go>
      {act ? <span {...stylex.props(x.switch)}>{act}</span> : <span {...stylex.props(x.switch)} title={`desk runs ${e.displayName}`}><Toggle id={`ext-${e.name}`} on={e.on} change={turn!} /></span>}
    </div>
  );
});

function Group({ title, about, children }: { title: string; about: string; children: ReactNode }) {
  return (
    <section {...stylex.props(x.group)}>
      <h3 {...stylex.props(x.groupHead)}>{title}<span {...stylex.props(x.groupAbout)}>{about}</span></h3>
      <ul {...stylex.props(x.rows)}>{children}</ul>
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
    <div {...stylex.props(x.detail)}>
      <Head html={e.icon} title={e.displayName}>
        {e.registry?.official && cloneElement(GLYPH.badge, sx("glyph", x.badge))}
        {e.registry ? `${e.registry.official ? "Official, from" : "From"} desk’s registry` : "In desk’s extensions folder"}{e.version && ` · ${e.version}`}
      </Head>
      <p {...stylex.props(x.lead)}>{e.description}</p>
      {e.mcp.length > 0 && <Tools e={e} />}
      {e.settings.length > 0 && (
        <Group title="Settings" about={`in ${e.file}`}>
          {e.settings.map((s) => <SettingRow key={s.key} s={s} file={e.file} save={save} />)}
        </Group>
      )}
      {e.commands.length > 0 && (
        <Group title="Commands" about="also in the command menu, Ctrl K">
          {e.commands.map((c) => (
            <Row flat key={c.command} id={c.command} title={c.title} about={c.command}>
              <SettingPick id={c.command} disabled={!e.on} onClick={() => void runCommand(c.command)}>Run</SettingPick>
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
          <li key={t.name} {...stylex.props(x.tool)}><span {...stylex.props(x.toolName)}>{t.name}</span><span {...stylex.props(x.toolAbout)}>{t.description}</span></li>
        ))}
      </Group>
    );
  });
}

function SettingRow({ s, file, save }: { s: Setting; file: string; save: (key: string, value: unknown) => Promise<boolean> }) {
  const type = [s.type ?? typeof s.default].flat()[0];
  const id = s.key;
  if (type === "boolean") return <Row flat id={id} title={titleOf(s.key)} about={s.description}><Switch id={id} on={s.value === true} change={(on) => void save(s.key, on)} /></Row>;
  if (s.enum) return (
    <Row flat id={id} title={titleOf(s.key)} about={s.description}>
      <SettingPick id={id} onClick={(m) => {
        if (toggled(m.currentTarget)) return;
        openMenu({ anchor: m.currentTarget, items: () => s.enum!.map((v, n) => ({ label: String(v), hint: s.enumDescriptions?.[n], current: v === s.value, run: () => save(s.key, v) })) });
      }}>{String(s.value)}</SettingPick>
    </Row>
  );
  if (type === "array" || type === "object") return (
    <Row flat wrap id={id} title={titleOf(s.key)} about={s.description}>
      <span {...stylex.props(x.value)}>Edit in {file.split("/").pop()}</span>
      <div {...stylex.props(x.code, !s.set && x.fallback)}>
        {[s.value].flat().map((item, n) => <div key={n}>{JSON.stringify(item, null, 1).replace(/\n\s*/g, " ")}</div>)}
      </div>
    </Row>
  );
  // A number field sends a number. The default typed in takes the setting out of settings.json, as desk's own.
  const number = type === "number" || type === "integer";
  return (
    <Row flat id={id} title={titleOf(s.key)} about={s.description}>
      <span {...stylex.props(x.field)}>
        <TextField id={id} short value={s.set ? String(s.value) : ""} placeholder={String(s.default ?? "")}
          save={(typed) => save(s.key, number ? (Number.isNaN(Number(typed)) ? typed : Number(typed)) : typed)} />
      </span>
    </Row>
  );
}

const NARROW = "@media (max-width: 769px)";

const x = stylex.create({
  barHead: {
    flex: "none",
    display: "flex",
    alignItems: "center",
    gap: space["--space-6"],
    boxSizing: "border-box",
    width: { default: "calc(var(--inbox-list) - 8px)", [NARROW]: "auto" },
  },
  barName: {
    textDecorationLine: "none",
    fontFamily: type["--font-title"],
    fontSize: part["--bar-title-size"],
    fontWeight: part["--bar-title-weight"],
    letterSpacing: part["--bar-title-spacing"],
    color: { default: color["--text-2"], [NARROW]: color["--text-3"], ":hover": color["--text-1"] },
  },
  crumb: { display: "flex", alignItems: "center", gap: space["--space-8"], minWidth: 0, color: color["--text-1"], whiteSpace: "nowrap" },
  unpicked: { display: { default: "flex", [NARROW]: "none" } },
  sep: { display: { default: "none", [NARROW]: "inline" } },
  barSwitch: { display: { default: "none", [NARROW]: "flex" } },
  split: { display: "grid", gridTemplateColumns: { default: "var(--inbox-list) minmax(0, 1fr)", [NARROW]: "minmax(0, 1fr)" }, height: "100%" },
  list: {
    overflow: "auto",
    paddingBlock: space["--space-8"],
    paddingInline: 0,
    borderRightWidth: { default: 1, [NARROW]: 0 },
    borderRightStyle: { default: "solid", [NARROW]: "none" },
    borderRightColor: { default: color["--border-1"], [NARROW]: "currentcolor" },
  },
  open: { overflow: "auto", minWidth: 0, containerType: "inline-size" },
  away: { display: { default: null, [NARROW]: "none" } },
  search: { position: "relative", display: "block", marginTop: 0, marginInline: space["--space-10"], marginBottom: space["--space-4"] },
  searchIcon: { position: "absolute", left: 10, top: 8, color: color["--text-3"], pointerEvents: "none" },
  searchField: { paddingLeft: 32 },
  sectionHead: {
    display: "flex",
    alignItems: "baseline",
    gap: space["--space-12"],
    minWidth: 0,
    marginTop: 14,
    marginInline: 18,
    marginBottom: space["--space-6"],
    whiteSpace: "nowrap",
    fontFamily: type["--font"],
    fontSize: type["--font-size-xs"],
    fontStyle: "normal",
    fontWeight: type["--weight-medium"],
    lineHeight: "16px",
    color: color["--text-3"],
  },
  sectionAbout: { minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", fontWeight: type["--weight-regular"], color: color["--text-4"] },
  empty: { marginBlock: space["--space-4"], marginInline: 18, fontSize: type["--font-size-xs"], color: color["--text-4"] },
  slot: { position: "relative", marginTop: 0, marginInline: space["--space-10"], marginBottom: 2 },
  row: {
    display: "flex",
    alignItems: "center",
    gap: space["--space-12"],
    height: "auto",
    paddingTop: space["--space-10"],
    paddingRight: 46,
    paddingBottom: space["--space-10"],
    paddingLeft: space["--space-8"],
    borderRadius: radius["--radius-field"],
    textDecorationLine: "none",
    fontWeight: part["--row-weight"],
    color: color["--text-1"],
    backgroundColor: { default: null, [stylex.when.ancestor(":hover")]: color["--bg-raised"] },
  },
  rowWide: { paddingRight: 84 },
  focus: { backgroundColor: { default: color["--row-hover"], [stylex.when.ancestor(":hover")]: color["--bg-raised"] } },
  selected: { backgroundColor: color["--bg-raised"] },
  selectedWide: {
    backgroundColor: { default: color["--bg-raised"], [NARROW]: "transparent" },
    backgroundImage: { default: null, [NARROW]: "none" },
    backgroundPosition: { default: null, [NARROW]: "0 0" },
  },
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
    backgroundColor: color["--bg-card"],
    color: color["--text-2"],
    "--tile-icon": "18px",
  },
  bigTile: { width: 40, height: 40, "--tile-icon": "20px" },
  lines: { flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 2 },
  name: {
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
    fontFamily: type["--font"],
    fontSize: type["--font-size-sm"],
    fontStyle: "normal",
    fontWeight: type["--weight-medium"],
    lineHeight: "17px",
    color: color["--text-1"],
  },
  about: {
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
    fontFamily: type["--font"],
    fontSize: type["--font-size-xs"],
    fontStyle: "normal",
    fontWeight: type["--weight-regular"],
    lineHeight: "15px",
    color: color["--text-3"],
  },
  offName: { color: color["--text-3"] },
  offText: { color: color["--text-4"] },
  switch: { position: "absolute", right: 8, top: 0, bottom: 0, display: "flex", alignItems: "center" },
  head: { display: "flex", alignItems: "center", gap: space["--space-12"], marginBottom: space["--space-16"] },
  headName: {
    fontFamily: type["--font"],
    fontSize: type["--font-size-sm"],
    fontStyle: "normal",
    fontWeight: type["--weight-medium"],
    lineHeight: "18px",
    color: color["--text-1"],
  },
  headLine: {
    display: "flex",
    alignItems: "center",
    gap: space["--space-4"],
    minWidth: 0,
    overflow: "hidden",
    whiteSpace: "nowrap",
    fontFamily: type["--font"],
    fontSize: type["--font-size-xs"],
    fontStyle: "normal",
    fontWeight: type["--weight-regular"],
    lineHeight: "16px",
    color: color["--text-3"],
  },
  badge: { flex: "none", width: 14, height: 14, color: color["--accent-text"] },
  detail: { width: 640, maxWidth: "calc(100% - 32px)", marginBlock: 0, marginInline: "auto", paddingTop: 28, paddingInline: 0, paddingBottom: 120 },
  lead: { margin: 0, fontSize: type["--font-size-sm"], lineHeight: "20px", color: color["--text-2"] },
  group: { marginTop: 22 },
  groupHead: {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "baseline",
    columnGap: 18,
    marginTop: 0,
    marginInline: 0,
    marginBottom: space["--space-6"],
    fontSize: type["--font-size-sm"],
    fontWeight: type["--weight-medium"],
    lineHeight: "20px",
    color: color["--text-1"],
  },
  groupAbout: { fontSize: type["--font-size-xs"], fontWeight: type["--weight-regular"], color: color["--text-4"] },
  rows: { margin: 0, padding: 0, listStyle: "none" },
  tool: {
    position: "relative",
    display: "flex",
    alignItems: "baseline",
    gap: space["--space-16"],
    paddingBlock: space["--space-8"],
    paddingInline: 0,
    "::before": {
      content: { default: null, ":not(:first-child)": "\"\"" } as unknown as string,
      position: "absolute",
      top: 0,
      left: 0,
      right: 0,
      borderTopWidth: 1,
      borderTopStyle: "solid",
      borderTopColor: color["--border-1"],
    },
  },
  toolName: {
    flex: "none",
    width: 170,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
    fontFamily: type["--mono"],
    fontSize: type["--font-size-xs"],
    fontStyle: "normal",
    fontWeight: 400,
    lineHeight: "16px",
    color: color["--text-1"],
  },
  toolAbout: {
    flex: 1,
    minWidth: 0,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
    fontSize: type["--font-size-xs"],
    lineHeight: "16px",
    color: color["--text-3"],
  },
  quiet: { fontSize: type["--font-size-xs"], color: color["--text-4"] },
  mono: {
    flex: "none",
    maxWidth: "55%",
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
    fontFamily: type["--mono"],
    fontSize: type["--font-size-xs"],
    lineHeight: "16px",
    color: color["--text-1"],
  },
  link: {
    flex: "none",
    maxWidth: "55%",
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
    fontSize: type["--font-size-xs"],
    lineHeight: "16px",
    textDecorationLine: "none",
    color: { default: color["--text-3"], ":hover": color["--text-1"] },
  },
  value: { flex: "none", fontSize: type["--font-size-xs"], color: color["--text-4"] },
  code: {
    flexBasis: "100%",
    minWidth: 0,
    boxSizing: "border-box",
    paddingBlock: 9,
    paddingInline: space["--space-12"],
    borderRadius: radius["--radius-field"],
    backgroundColor: color["--bg-raised"],
    fontFamily: type["--mono"],
    fontSize: 12,
    fontStyle: "normal",
    fontWeight: 400,
    lineHeight: "18px",
    color: color["--text-2"],
    overflowWrap: "anywhere",
  },
  fallback: { color: color["--text-3"] },
  field: { flex: "none", display: "flex", alignItems: "center" },
});
