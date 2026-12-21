// The new issue panel: Linear's create panel, measured on linear.app on 2026-10-14 (desk.js openCreator). A title, a
// description, chips that open the same menus as an issue's own, a list group's + presetting what the group says,
// and a Create more switch beside the Create issue button. C, the sidebar's pencil and Add sub-issue open it. Enter in
// the title moves to the description, Ctrl+Enter creates, Esc closes, and what you typed waits in localStorage as a
// draft until it is created, as Linear keeps its drafts. Its keys are read on the window in the capture phase, ahead
// of the page's Esc and its shortcuts; an open menu still gets its keys first, since the panel steps aside then.
import * as stylex from "@stylexjs/stylex";
import { observer } from "mobx-react-lite";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { postJson, reason } from "../api/http";
import { go } from "../app/nav";
import { draftLabelMenu, hue } from "../issues/labels";
import { FieldChip, LabelDot } from "../ui/Chip";
import { folderMenu, linkMenu, parentPicker, valueMenu, waitingMenu } from "../issues/menus";
import { nameOf, type Field } from "../lib/desk";
import { keyOf } from "../lib/keys";
import { label as dayLabel } from "../lib/periods";
import { datePicker } from "../ui/datepicker";
import { fieldIcon, GLYPH } from "../ui/icons";
import { closeMenu, menus, toggled } from "../ui/menu";
import { toast } from "../ui/toast";
import { reloadPages, ui, type CreatorPreset } from "../store/ui";
import { showChat } from "../sessions/Half";
import { Button } from "../ui/Button";
import { IconButton } from "../ui/IconButton";
import { sx } from "../ui/sx";
import { Switch, SwitchLabel } from "../ui/Switch";
import { color, shadow, space, type } from "../ui/tokens.stylex";

const BLANK = { title: "", body: "", state: "backlog", priority: "none", waiting_on: "", due: "", folder: "", parent: "", parentTitle: "",
  labels: {} as Record<string, string>, links: [] as string[] };
type Draft = typeof BLANK;

const linkName = (link: string) => {
  const pr = link.match(/github\.com\/[^/]+\/([^/]+)\/pull\/(\d+)/), ticket = link.match(/\/browse\/([A-Z][A-Z0-9]*-\d+)/i);
  const name = pr ? `${pr[1]} #${pr[2]}` : ticket ? ticket[1].toUpperCase() : link.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "");
  return name.length > 40 ? `${name.slice(0, 39)}…` : name;
};

type Chip = Field | "waiting" | "labels" | "links" | "due" | "folder" | "parent";

export const CreatorHost = observer(function CreatorHost() {
  const preset = ui.creator;
  return preset ? <Creator key={JSON.stringify(preset)} preset={preset} /> : null;
});

function Creator({ preset }: { preset: CreatorPreset }) {
  const [draft, setDraft] = useState<Draft>(() => ({ ...BLANK, ...JSON.parse(localStorage.newIssueDraft ?? "{}"), ...preset }));
  const [more, setMore] = useState(localStorage.createMore === "1");
  const title = useRef<HTMLTextAreaElement>(null), body = useRef<HTMLTextAreaElement>(null), form = useRef<HTMLFormElement>(null);
  const s = useRef({ box: null as HTMLTextAreaElement | null, composing: false, escDown: false, sending: false, draft });
  s.current.draft = draft;

  const fit = (box: HTMLTextAreaElement | null) => { if (box) { box.style.height = "auto"; box.style.height = `${box.scrollHeight}px`; } };
  useLayoutEffect(() => { fit(title.current); fit(body.current); });

  function close(keep = true) {
    const d = s.current.draft;
    if (keep && (d.title.trim() || d.body.trim())) localStorage.newIssueDraft = JSON.stringify(d);
    else localStorage.removeItem("newIssueDraft");
    if (menus.current) closeMenu();
    ui.closeCreator();
  }

  async function submit() {
    const d = s.current.draft, name = d.title.trim().replace(/\s+/g, " ");
    if (!name) { toast("Give the issue a title first"); title.current?.focus(); return; }
    if (s.current.sending) return;
    s.current.sending = true;
    const res = await postJson("/api/issues", {
      title: name, body: d.body, state: d.state, priority: d.priority, waiting_on: d.state === "waiting" ? d.waiting_on : null,
      due: d.due || null, folder: d.folder || null, parent: d.parent || null, labels: d.labels, links: d.links ?? [],
    });
    s.current.sending = false;
    if (!res.ok) { toast(await reason(res)); return; }
    const made = (await res.json()) as { parent: string | null; url: string };
    if (more) {
      localStorage.removeItem("newIssueDraft");
      setDraft((now) => ({ ...now, title: "", body: "", links: [] }));
      title.current?.focus();
    } else close(false);
    toast(made.parent ? "Sub-issue created" : "Issue created", { label: "View issue", run: () => go(made.url) });
    await reloadPages();
  }

  // A chip's menu is desk's own; when it closes, the caret goes back to the box it left.
  function choose(what: Chip, anchor: Element, current = "") {
    // x and y keep a menu in place when its chip goes, as the unset Labels chip does at the first tick.
    const { left, bottom } = anchor.getBoundingClientRect();
    const back = () => { if (ui.creator) (s.current.box ?? title.current)?.focus(); };
    const where = { anchor, x: left, y: bottom + 4, onClose: back };
    // The draft changes ahead of the render, since an open menu reads it again as soon as it ticks a label.
    const set = (changes: Partial<Draft>) => { s.current.draft = { ...s.current.draft, ...changes }; setDraft(s.current.draft); };
    const waiting = () => waitingMenu(s.current.draft.waiting_on, where, (who) => set({ waiting_on: who }));
    if (what === "waiting") waiting();
    else if (what === "labels") draftLabelMenu(() => s.current.draft.labels ?? {}, (labels) => set({ labels }), where);
    else if (what === "links") linkMenu(current, where, (link) => {
      const links = s.current.draft.links ?? [];
      set({ links: [...new Set(current ? links.map((l) => (l === current ? link : l)) : [...links, link])].filter(Boolean) });
    });
    else if (what === "due") datePicker({ anchor, title: "Due date", current: draft.due || null, kinds: ["day"], time: true, set: (day) => set({ due: day ?? "" }), onClose: back });
    else if (what === "folder") folderMenu(draft.folder, anchor, (folder) => set({ folder }), back);
    else if (what === "parent") parentPicker(draft.parent, "", where, (slug, name) => set({ parent: slug, parentTitle: name }));
    else valueMenu(what, draft[what], where, (value) => {
      set({ [what]: value });
      if (value === "waiting" && draft.state !== "waiting") waiting(); // a wait says on whom
    });
  }

  // Esc's keyup closes too, for when an input method kept its keydown; Tab stays inside the panel.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const k = keyOf(e), st = s.current;
      if (e.type === "keyup") {
        if (k === "Escape" && !st.escDown && !menus.current) close();
        if (k === "Escape") st.escDown = false;
        return;
      }
      if (k === "Escape") st.escDown = true;
      if (menus.current || e.isComposing || st.composing) return;
      if (k === "Escape") close();
      // Ctrl ⇧ L leaves the panel for the chat, keeping the draft as Esc does (Half.tsx, showChat).
      else if (e.ctrlKey && e.shiftKey && !e.altKey && !e.metaKey && e.code === "KeyL") { close(); showChat(); e.preventDefault(); }
      else if (k === "Enter" && (e.ctrlKey || e.metaKey)) submit();
      else if (k === "Enter" && e.target === title.current) body.current?.focus();
      else if (k === "Tab") {
        const stops = [...(form.current?.querySelectorAll<HTMLElement>("textarea, button, input") ?? [])], i = stops.indexOf(document.activeElement as HTMLElement);
        stops[(i + (e.shiftKey ? -1 : 1) + stops.length) % stops.length]?.focus();
      }
      else return;
      e.preventDefault();
      e.stopImmediatePropagation();
    }
    addEventListener("keydown", onKey, true);
    addEventListener("keyup", onKey, true);
    const t = title.current;
    t?.focus();
    t?.setSelectionRange(t.value.length, t.value.length);
    return () => {
      removeEventListener("keydown", onKey, true);
      removeEventListener("keyup", onKey, true);
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const unset = { priority: draft.priority === "none", parent: !draft.parent };
  const labels = Object.entries(draft.labels ?? {});
  const chip = (what: Chip, titleText: string, content: React.ReactNode, isUnset = false, key?: string, current?: string) => (
    <FieldChip key={key} unset={isUnset} data-field={what} title={titleText}
      onClick={(e) => { if (!toggled(e.currentTarget)) choose(what, e.currentTarget, current); }}>{content}</FieldChip>
  );
  return (
    <div {...sx("creator", c.creator)} onMouseDown={(e) => { if (e.target === e.currentTarget && !menus.justClosed) close(); }}>
      <form ref={form} {...stylex.props(c.panel)} role="dialog" aria-modal="true" aria-label="New issue"
        onSubmit={(e) => { e.preventDefault(); submit(); }}
        onFocus={(e) => { if ((e.target as Element).matches("textarea")) s.current.box = e.target as unknown as HTMLTextAreaElement; }}
        onCompositionStart={() => { s.current.composing = true; }} onCompositionEnd={() => { s.current.composing = false; }}>
        <header {...stylex.props(c.head)}><span>New issue</span><IconButton round xstyle={c.close} type="button" label="Close" title="Close  Esc" onClick={() => close()} icon={GLYPH.close} /></header>
        {/* A title is one line: a pasted line break becomes a space. */}
        <textarea ref={title} {...stylex.props(c.box, c.title)} rows={1} placeholder="Issue title" aria-label="Issue title" value={draft.title}
          onChange={(e) => setDraft({ ...draft, title: e.target.value.replace(/\s*\n\s*/g, " ") })} />
        <textarea ref={body} {...stylex.props(c.box, c.body)} placeholder="Add description…" aria-label="Issue description" value={draft.body}
          onChange={(e) => setDraft({ ...draft, body: e.target.value })} />
        <div {...stylex.props(c.fields)}>
          {chip("state", "Change status", <>{fieldIcon("state", draft.state)}<span>{nameOf("state", draft.state)}</span></>)}
          {chip("priority", "Change priority", <>{fieldIcon("priority", draft.priority)}<span>{unset.priority ? "Priority" : nameOf("priority", draft.priority)}</span></>, unset.priority)}
          {draft.state === "waiting" && chip("waiting", "Who or what it waits on", <>{GLYPH.clock}<span>{draft.waiting_on || "Waiting on"}</span></>, !draft.waiting_on)}
          {labels.map(([k, v]) => chip("labels", "Change labels", <><LabelDot hue={hue(`${k}:${v}`)} /><span>{k}:{v}</span></>, false, k))}
          {!labels.length && chip("labels", "Add labels", <>{GLYPH.label}<span>Labels</span></>, true)}
          {(draft.links ?? []).map((link) => chip("links", link, <>{GLYPH.link}<span>{linkName(link)}</span></>, false, link, link))}
          {chip("links", "Add a Jira ticket, pull request or web page", <>{GLYPH.link}<span>Thread</span></>, true)}
          {chip("due", "Set due date", <>{GLYPH.calendar}<span>{draft.due ? dayLabel(draft.due) : "Due date"}</span></>, !draft.due)}
          {chip("folder", "Pick the folder the issue's session starts in; ~ until you pick one", <>{GLYPH.folder}<span>{draft.folder || "Folder"}</span></>, !draft.folder)}
          {chip("parent", "Set parent", <>{GLYPH.parent}<span>{unset.parent ? "Parent" : draft.parentTitle || draft.parent}</span></>, unset.parent)}
        </div>
        <footer {...stylex.props(c.foot)}>
          <SwitchLabel><Switch small on={more}
            change={(on) => { setMore(on); if (on) localStorage.createMore = "1"; else delete localStorage.createMore; }} />Create more</SwitchLabel>
          <Button variant="primary" title="Create issue  Ctrl Enter">Create issue</Button>
        </footer>
      </form>
    </div>
  );
}

const c = stylex.create({
  creator: { position: "fixed", inset: 0, zIndex: 25, backgroundColor: color["--overlay"] },
  panel: {
    position: "absolute",
    top: "13vh",
    left: "50%",
    transform: "translateX(-50%)",
    width: "min(750px, calc(100vw - 32px))",
    boxSizing: "border-box",
    display: "flex",
    flexDirection: "column",
    margin: 0,
    padding: 13,
    backgroundColor: color["--bg-pop"],
    borderWidth: "0.5px",
    borderStyle: "solid",
    borderColor: color["--border-pop"],
    borderRadius: 21,
    boxShadow: shadow["--shadow-pop"],
  },
  head: { display: "flex", alignItems: "center", height: 28, paddingLeft: space["--space-6"], color: color["--text-2"] },
  close: { marginLeft: "auto" },
  box: {
    display: "block",
    boxSizing: "border-box",
    width: "calc(100% - 12px)",
    marginBlock: 0,
    marginInline: space["--space-6"],
    padding: 0,
    borderWidth: 0,
    borderStyle: "none",
    borderColor: "currentcolor",
    backgroundColor: "transparent",
    backgroundImage: "none",
    backgroundPosition: "0 0",
    resize: "none",
    outline: "none",
    overflow: "hidden",
    fontFamily: type["--font"],
    color: color["--text-1"],
    "::placeholder": { color: color["--text-4"] },
  },
  title: {
    marginTop: 17,
    fontStyle: "normal",
    fontVariant: "normal",
    fontStretch: "normal",
    fontWeight: type["--weight-semibold"],
    fontSize: type["--font-size-xl"],
    lineHeight: "26px",
    letterSpacing: "-0.1px",
  },
  body: {
    minHeight: 76,
    maxHeight: "50vh",
    overflow: "auto",
    paddingTop: space["--space-6"],
    paddingBottom: space["--space-12"],
    fontStyle: "normal",
    fontVariant: "normal",
    fontStretch: "normal",
    fontWeight: type["--weight-regular"],
    fontSize: type["--font-size-lg"],
    lineHeight: "22.5px",
    letterSpacing: "-0.1px",
    color: color["--text-2"],
  },
  fields: { display: "flex", flexWrap: "wrap", gap: space["--space-6"], marginTop: space["--space-6"] },
  foot: { display: "flex", alignItems: "center", justifyContent: "flex-end", gap: space["--space-12"], marginTop: space["--space-24"] },
});
