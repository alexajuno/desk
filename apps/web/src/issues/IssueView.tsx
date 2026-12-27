// What a chat draws of its issue: its status, its next step, the landing steps Approve runs, and its screens.
import * as stylex from "@stylexjs/stylex";
import { observable, runInAction } from "mobx";
import { observer } from "mobx-react-lite";
import { useState, type ReactNode } from "react";
import { Button, Checkbox } from "luic";
import { post, said } from "../api/http";
import { statusOf } from "../agents/listing";
import { STATE_NAMES, STATUS_NAMES, type Field, type IssueRow, type State, type TreeRow } from "../lib/desk";
import { StateIcon } from "../ui/icons";
import { toggled } from "../ui/menu";
import { toast } from "luic";
import { reloadPages, ui } from "../store/ui";
import type { IssueEvent } from "../store/issues";
import { fieldMenu } from "./menus";
import { FieldChip, Pill } from "../ui/Chip";
import { sx } from "../ui/sx";
import { color, radius, space, type } from "../ui/tokens.stylex";
import { painted } from "./painted";

export { useEditorKeys } from "luic";
export { Title } from "../ui/Title";

export interface Screen { key: string; before: string | null; after: string | null }

export interface StepButton {
  label: string;
  action?: string;
  chat?: boolean;
  disabled?: boolean;
  title?: string;
}

export interface IssuePageData {
  issue: IssueRow;
  body: string;
  body_html: string;
  trail: { slug: string; title: string }[];
  kids: TreeRow[];
  progress: [number, number];
  screens: Screen[]; // the screens a UI change touched, from the issue's screens/ folder
  events: IssueEvent[];
  plan: string; // the Plan, as Markdown, or ""
  plan_card: [string, string] | null; // the Plan drawn, above its "### Details" and under it, as its chat shows it
  context_html: string; // the Context drawn, which its chat opens on, folded
  result: string; // an older issue's Result, as Markdown, or ""
  result_html: string;
  card: [string, string] | null; // that Result drawn, its card and its write-up, when it has a "### Details"
  reviewing: boolean; // its session said how the work lands: Approve shows
  session_kind: string | null;
  live: string;
  step: { text: string; button: StepButton | null };
  landed: string | null; // in done, where its session said the work landed
  lands: LandsData | null; // while Approve shows, the steps it runs, as its session gave them
}

type LandsData = { steps: string[]; landed?: string; state?: "running" | "waiting"; waiting_on?: string };

// The step's tooltip: its label and key, then where the issue stands when that says more than its status does.
const stepTip = (head: string, text: string, state: State) => (text === STATE_NAMES[state] ? head : `${head}\n${text}`);

// The step of an issue landing (pages.ts, step), drawn at once on Approve.
const LANDING: IssuePageData["step"] = { text: "Landing", button: { label: "Landing…", disabled: true } };
// The same on Start, whose chat takes seconds to start, for Haiku's pick and the host: pressed with nothing to show, it was
// pressed again.
const STARTING: IssuePageData["step"] = { text: "Starting", button: { label: "Starting…", disabled: true } };

// The landing steps you unticked, by their place, which Approve skips: by the issue and the steps it was given, so
// that the ticks at its chat's end and the Approve in its chat's head skip the same ones, and a new set starts all ticked.
const skips = observable.map<string, number[]>();

export function landSkip(slug: string, steps: string[] | null): [number[], (skip: number[]) => void] {
  const key = `${slug}\n${steps?.join("\n") ?? ""}`;
  return [skips.get(key) ?? [], (skip) => runInAction(() => skips.set(key, skip))];
}

// An issue's step, its one primary button, and the landing steps Approve runs, which you untick to skip: on its page,
// and in its chat, the step in its head and the landing steps at its end.
export function useStep(data: IssuePageData) {
  const p = painted(data.issue);
  // Trust folder takes the step's place once starting the issue's session found its folder untrusted.
  const [trustFor, setTrustFor] = useState<string | null>(null);
  // Approve shows Landing while the server is still handing the work to the session, which takes a second or more.
  const landing = p.state === "landing" && data.issue.state !== "landing";
  const starting = p.state === "running" && data.step.button?.action === "start";
  const step = landing ? LANDING : starting ? STARTING : data.step;
  const steps = data.lands?.steps ?? null;
  const [skip, setSkip] = landSkip(p.slug, steps);

  // A form route of the old pages: Start, Approve, Trust folder. What its redirect says shows as a toast.
  async function act(action: string) {
    const slug = p.slug;
    if (action === "approve") {
      ui.paint(slug, "state", "landing");
      setTrustFor(null);
    }
    if (action === "start") ui.paint(slug, "state", "running");
    try {
      const res = await post(`/issue/${slug}/${action}`, action === "approve" && skip.length ? { skip: skip.join(",") } : {});
      const { msg, trust } = said(res);
      if (msg) toast(msg);
      setTrustFor(trust ? slug : null);
      await reloadPages();
    } finally {
      ui.unpaint(slug);
    }
  }

  return { p, step, landing, steps, skip, setSkip, trust: trustFor === p.slug, act };
}

// Each screen a UI change touched, its before beside its after; a screen with only an after is new, with only a before
// removed, and shows alone. Each opens full size in a tab.
export function Screens({ slug, screens, card = false }: { slug: string; screens: Screen[]; card?: boolean }) {
  if (!screens.length) return null;
  const shot = (name: string, label: string, key: string) => {
    const href = `/issue/${slug}/screens/${name}`;
    return (
      <a {...stylex.props(s.shot)} href={href} target="_blank" rel="noreferrer" key={label}>
        <span {...stylex.props(s.shotLabel)}>{label}</span>
        <img {...stylex.props(s.shotImg, card && s.shotImgCard)} src={href} alt={`${key}, ${label}`} />
      </a>
    );
  };
  return (
    <div {...stylex.props(s.screens, card && s.screensCard)}>
      {screens.map((one) => (
        <div {...stylex.props(card && s.screenCard)} key={one.key}>
          <div {...stylex.props(s.screenName)}>{one.key.replace(/-/g, " ")}{!one.before && <Pill>new</Pill>}{!one.after && <Pill>removed</Pill>}</div>
          <div {...stylex.props(s.screenPair, card && s.screenPairCard)}>
            {one.before && shot(one.before, "Before", one.key)}
            {one.after && shot(one.after, "After", one.key)}
          </div>
        </div>
      ))}
    </div>
  );
}

// The step, the one primary button, which Ctrl Enter presses (Frame.tsx): on a note's page, and at the right of a chat's
// head.
export function StepButtons({ p, step, trust, act, xstyle }: {
  p: IssueRow; step: IssuePageData["step"]; trust: boolean; act: (action: string) => void; xstyle?: stylex.StyleXStyles;
}) {
  const b = step.button;
  if (trust) {
    return (
      <Button variant="primary" className="step" xstyle={xstyle} type="button" title="Tells Claude Code to trust this folder, as accepting its prompt does"
        onClick={() => act("trust")}>Trust folder</Button>
    );
  }
  if (!b || b.chat) return null;
  return (
    <Button variant="primary" className="step" xstyle={xstyle} type="button" disabled={b.disabled} title={b.disabled ? undefined : stepTip(`${b.label}  Ctrl Enter`, step.text, p.state)}
      onClick={() => act(b.action!)}>{b.label}</Button>
  );
}

// What Approve runs to land the work, as the issue's session said (land.ts, Lands), each ticked: untick one to skip it.
// Ticks as Linear's checklist draws them in a description; a step left out reads dimmed and struck through.
export function Lands({ lands, skip, setSkip, action, card = false }: { lands: LandsData; skip: number[]; setSkip: (skip: number[]) => void; action?: ReactNode; card?: boolean }) {
  const { steps, state, waiting_on } = lands;
  const leaves = state === "waiting" ? ` · then ${STATE_NAMES.waiting} on ${waiting_on}` : state ? ` · stays ${STATE_NAMES[state]}` : "";
  if (!steps.length) return <p {...stylex.props(s.lands, s.landsNone, card && s.landsCard)}>Nothing to land: Approve marks it done.</p>;
  return (
    <div {...stylex.props(s.lands, card && s.landsCard)}>
      <div {...sx("review-lands-head", s.landsHead, card && s.landsHeadCard)}><span {...stylex.props(s.landsWhat)}>Approve runs{leaves}</span>{action}</div>
      <ul {...stylex.props(s.landsList)}>
        {steps.map((step, n) => {
          const on = !skip.includes(n);
          return (
            <li key={n}>
              <label {...stylex.props(s.landsStep)} title={on ? "Untick to skip this step" : "Tick to run this step"}>
                <Checkbox xstyle={s.landsTick} checked={on} onChange={() => setSkip(on ? [...skip, n] : skip.filter((x) => x !== n))} />
                <code {...stylex.props(s.landsCode, !on && s.landsSkipped)}>{step}</code>
              </label>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

// A pick button: opens the status or priority menu under itself.
function Pick({ look, unset, slug, field, value, title, children }: { look: "filled" | "quiet"; unset?: boolean; slug: string; field: Field; value: string; title: string; children: ReactNode }) {
  const attrs = { "data-slug": slug, "data-field": field, [`data-${field}`]: value, title, onClick: (e: React.MouseEvent<HTMLButtonElement>) => { if (!toggled(e.currentTarget)) fieldMenu(slug, field, value, { anchor: e.currentTarget }); } };
  return <FieldChip hook="pick" look={look} unset={unset} {...attrs}>{children}</FieldChip>;
}

// An issue's status at the head of its chat, before its title, as an issue's row in a list starts with it: its icon
// alone, a quiet chip filled only under the mouse, that opens the menu it opens on the issue's page. Its priority and
// labels live in the details under the head, with P ("looks valid", the user, 28 Oct).
export const HeadStatus = observer(function HeadStatus({ issue }: { issue: IssueRow }) {
  const p = painted(issue), status = statusOf(p.slug) ?? p.state;
  return (
    <Pick look="quiet" slug={p.slug} field="state" value={p.state} title={`${STATUS_NAMES[status]}: change status  S`}>
      <span {...sx("icon", s.icon)} data-field="state"><StateIcon state={status} /></span>
    </Pick>
  );
});

const s = stylex.create({
  icon: { display: "inline-flex" },
  lands: { marginTop: 0, marginInline: 0, marginBottom: space["--space-12"], fontSize: type["--font-size-sm"] },
  landsNone: { color: color["--text-3"] },
  landsCard: { marginBottom: 0 },
  landsHead: { marginBottom: space["--space-4"], fontWeight: type["--weight-medium"], color: color["--text-3"] },
  landsHeadCard: { display: "flex", alignItems: "center", height: 28, marginBottom: space["--space-2"] },
  landsWhat: { minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
  landsList: { listStyleType: "none", margin: 0, paddingLeft: space["--space-4"] },
  landsStep: { display: "flex", alignItems: "flex-start", gap: space["--space-8"], minHeight: 24, cursor: "pointer" },
  landsTick: { flex: "none", marginTop: 5, marginInline: 0, marginBottom: 0 },
  landsCode: { marginTop: space["--space-2"], wordBreak: "break-all" },
  landsSkipped: { color: color["--text-3"], textDecorationLine: "line-through" },
  screens: { display: "flex", flexDirection: "column", gap: 20, marginBottom: space["--space-12"] },
  screensCard: { flexDirection: "row", gap: space["--space-16"], overflowX: "auto", marginBottom: space["--space-8"] },
  screenCard: { flex: "none" },
  screenName: {
    display: "flex",
    alignItems: "center",
    gap: space["--space-8"],
    marginBottom: space["--space-6"],
    fontSize: type["--font-size-sm"],
    fontWeight: type["--weight-medium"],
    color: color["--text-2"],
    textTransform: "capitalize",
  },
  screenPair: { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(0, 1fr))", gap: space["--space-12"], alignItems: "start" },
  screenPairCard: { gridTemplateColumns: "none", gridAutoFlow: "column" },
  shot: { display: "flex", flexDirection: "column", gap: space["--space-4"], minWidth: 0, color: "inherit", textDecorationLine: "none" },
  shotLabel: { fontSize: type["--font-size-xs"], color: color["--text-3"] },
  shotImg: {
    display: "block",
    width: "auto",
    height: "auto",
    maxWidth: "100%",
    maxHeight: 420,
    objectFit: "contain",
    objectPosition: "top left",
    borderWidth: 1,
    borderStyle: "solid",
    borderColor: color["--border-shot"],
    borderRadius: radius["--radius-control"],
  },
  shotImgCard: { height: 130, maxWidth: "none", maxHeight: "none" },
});
