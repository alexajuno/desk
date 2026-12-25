// An issue, as its page shows it (templates/issue_view.html); the Inbox's right pane and its chat's Issue tab show the
// same. Its actions sit in a row over its Properties (Actions), and its status shows once, in Properties, where a click
// changes it. Ctrl+Enter presses the step and I opens the chat, as the buttons' tooltips say.
import * as stylex from "@stylexjs/stylex";
import { observable, runInAction } from "mobx";
import { observer } from "mobx-react-lite";
import { Fragment, useLayoutEffect, useState, type ReactNode } from "react";
import { Link } from "react-router";
import { Button, Checkbox, PropButton, PropText, RingButton } from "luic";
import { post, said } from "../api/http";
import { go, Go } from "../app/nav";
import { Threads } from "./Threads";
import { Activity } from "./Activity";
import { sent, whole } from "../sessions/time";
import { statusOf } from "../agents/listing";
import { PRIORITY_NAMES, STATE_NAMES, STATUS_NAMES, type Field, type IssueRow, type Priority, type State, type TreeRow } from "../lib/desk";
import { CHATS_ICON, fieldIcon, GLYPH, PrioIcon, StateIcon } from "../ui/icons";
import { toggled } from "../ui/menu";
import { showFolded } from "../ui/folds";
import { toast } from "luic";
import { reloadPages, ui } from "../store/ui";
import { issues, type IssueEvent } from "../store/issues";
import { copyId, copyUrl, setField, setFolder } from "./actions";
import { openSession } from "../sessions/Dock";
import { fieldMenu, folderMenu, waitingMenu } from "./menus";
import { datePicker } from "../ui/datepicker";
import { hue, labelMenu } from "./labels";
import { DueChip, FieldChip, LabelChip, LabelDot, Pill } from "../ui/Chip";
import { sx } from "../ui/sx";
import { color, radius, space, type } from "../ui/tokens.stylex";
import { painted } from "./painted";
import { Tree } from "./Tree";
import { Description } from "../editor/Description";
import { FoldToggle, foldHead } from "../ui/FoldToggle";
import { Title } from "../ui/Title";

export { useEditorKeys } from "luic";
export { Title } from "../ui/Title";

export interface Screen { key: string; before: string | null; after: string | null }
interface Artifact { name: string; editor: string; mtime: number }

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
  artifacts: Artifact[];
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

const Html = ({ className, html }: { className: string; html: string }) => (
  <div className={className} dangerouslySetInnerHTML={{ __html: html }} />
);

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
export function useStep(data: IssuePageData, inInbox = false) {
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
      const res = await post(`/issue/${slug}/${action}`, {
        ...(inInbox && { src: "inbox" }), ...(action === "approve" && skip.length && { skip: skip.join(",") }),
      });
      const to = new URL(res.url), note = to.searchParams.get("note");
      if (inInbox && to.pathname === "/inbox" && note) {
        toast(note);
        const next = to.searchParams.get("i");
        go(next ? `/inbox?i=${encodeURIComponent(next)}` : "/inbox", { replace: true });
      } else {
        const { msg, trust } = said(res);
        if (msg) toast(msg);
        setTrustFor(trust ? slug : null);
      }
      await reloadPages();
    } finally {
      ui.unpaint(slug);
    }
  }

  return { p, step, landing, steps, skip, setSkip, trust: trustFor === p.slug, act };
}

// parents: the line of its parents over its title, where no top bar names them, as the issue's page does (IssuePage).
// inChat: as its chat's Issue tab.
export const IssueView = observer(function IssueView({ data, inInbox = false, parents = true, inChat = false }: { data: IssuePageData; inInbox?: boolean; parents?: boolean; inChat?: boolean }) {
  const { p, step, steps, skip, setSkip, trust, act } = useStep(data, inInbox);

  useLayoutEffect(() => showFolded());

  return (
    <div {...stylex.props(s.pane)}>
      <div {...sx("issue", s.issue)} data-slug={p.slug} data-state={p.state} data-priority={p.priority} data-parent={p.parent ?? ""}
        {...(p.session ? { "data-session": p.session.slice(0, 8) } : {})}>
        <div {...stylex.props(s.main)}>
          {parents && data.trail.length > 0 && <Parents trail={data.trail} />}
          <Title title={p.title} save={(t) => setField(p.slug, "title", t)} />
          <Chips p={p} />
          {/* What Approve runs comes first, right under the title. The last step's report, in the chat, says
              what the work is; an older issue's Result stays below, with its document. */}
          {data.reviewing && data.lands && (
            <div {...stylex.props(s.review)}>
              <div {...stylex.props(s.sectionLabel, s.flush)}>Review</div>
              <Lands lands={data.lands} skip={skip} setSkip={setSkip} />
              <Screens slug={p.slug} screens={data.screens} />
            </div>
          )}
          {/* The issue's one document: its Context, then its Plan, which its session writes through the API, and an
              older issue's Result. Then the
              sub-issues, which the agent files, so the section shows only once there is one (Add sub-issue is in the ⋯
              menu). */}
          <Description key={p.slug} body={data.body} save={(t, base) => setField(p.slug, "body", t, base)} />
          {data.artifacts.length > 0 && <Files slug={p.slug} artifacts={data.artifacts} />}
          {!(data.reviewing && steps) && data.screens.length > 0 && (
            <section className="sec" data-sec="screens">
              <SecHead>Screens</SecHead>
              <div className="sec-body"><Screens slug={p.slug} screens={data.screens} /></div>
            </section>
          )}
          {data.kids.length > 0 && (
            <section className="sec" data-sec="sub-issues">
              <SecHead>Sub-issues
                {data.progress[1] > 0 && <Pill>{`${data.progress[0]}/${data.progress[1]} done`}</Pill>}
              </SecHead>
              <div className="sec-body"><Tree items={data.kids} sub /></div>
            </section>
          )}
          <Threads key={`links ${p.slug}`} slug={p.slug} />
          <hr {...stylex.props(s.rule)} />
          <Activity key={`activity ${p.slug}`} slug={p.slug} events={data.events} />
        </div>
        <div {...stylex.props(s.side)}>
          <Actions p={p} step={step} trust={trust} act={act} inChat={inChat} />
          <Properties data={data} p={p} />
        </div>
      </div>
    </div>
  );
});

function Files({ slug, artifacts }: { slug: string; artifacts: Artifact[] }) {
  return (
    <div {...stylex.props(s.files)}>
      {artifacts.map((a) => {
        const href = `/issue/${slug}/f/${encodeURIComponent(a.name)}`;
        return (
          <Link {...stylex.props(s.file)} to={href} key={a.name}>
            <img {...stylex.props(s.fileThumb)} src={`${href}?raw&v=${a.mtime}`} alt="" />
            <span {...stylex.props(s.fileName)}>{a.name}</span>
            <span {...stylex.props(s.fileWhen)} title={whole(a.mtime)}>{sent(a.mtime)}</span>
          </Link>
        );
      })}
    </div>
  );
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

// The issue's actions, in a row over its Properties, as Linear's issue has Copy issue URL and its kin.
function Actions({ p, step, trust, act, inChat }: {
  p: IssueRow; step: IssuePageData["step"]; trust: boolean; act: (action: string) => void; inChat: boolean;
}) {
  const session = p.session, b = step.button, starting = step === STARTING;
  const open = session ? (inChat ? null : () => openSession(session, p.slug)) : b?.action === "start" || starting ? () => act("start") : null;
  const agentStep = !trust && Boolean(b?.chat || b?.action === "start" || starting);
  const tip = session ? "Open the issue's chat  I" : "Start the issue's chat";
  return (
    <div {...sx("issue-acts", s.acts)}>
      <RingButton xstyle={s.act} type="button" label="Copy issue URL" onClick={() => copyUrl(p.slug)} icon={GLYPH.link} />
      <RingButton xstyle={s.act} type="button" label="Copy issue ID" onClick={() => copyId(p.slug)} icon={GLYPH.id} />
      {open && (
        <RingButton className={agentStep ? "step issue-agent" : "issue-agent"} xstyle={s.act} type="button" text="Agent" label={tip.split("  ")[0]} disabled={starting}
          title={agentStep ? stepTip(`${tip}  Ctrl Enter`, step.text, p.state) : tip} onClick={open} icon={CHATS_ICON} />
      )}
      <StepButtons p={p} step={agentStep ? { ...step, button: null } : step} trust={trust} act={act} xstyle={s.act} />
    </div>
  );
}

// The step, the one primary button, which Ctrl Enter presses (Frame.tsx): over the issue's Properties, and at the
// right of its chat's head.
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
function Pick({ look, unset, slug, field, value, title, children }: { look?: "filled" | "quiet"; unset?: boolean; slug: string; field: Field; value: string; title: string; children: ReactNode }) {
  const attrs = { "data-slug": slug, "data-field": field, [`data-${field}`]: value, title, onClick: (e: React.MouseEvent<HTMLButtonElement>) => { if (!toggled(e.currentTarget)) fieldMenu(slug, field, value, { anchor: e.currentTarget }); } };
  if (look) return <FieldChip hook="pick" look={look} unset={unset} {...attrs}>{children}</FieldChip>;
  return <PropButton hook="pick" {...attrs}>{children}</PropButton>;
}

// An issue's status at the head of its chat, before its title, as an issue's row in a list starts with it: its icon
// alone, a quiet chip filled only under the mouse, that opens the menu it opens on the issue's page. Its priority and
// labels live in the details under the head, with P ("looks valid", the user, 28 Oct).
export const HeadStatus = observer(function HeadStatus({ issue }: { issue: IssueRow }) {
  const p = painted(issue), status = statusOf(p.slug) ?? p.state;
  return (
    <Pick look="quiet" slug={p.slug} field="state" value={p.state} title={`${STATUS_NAMES[status]}: change status  S`}>
      <span {...sx("icon", chipIcon.icon)} data-field="state"><StateIcon state={status} /></span>
    </Pick>
  );
});

// Its parents, the farthest first, each a link, as the issue page's crumb has them without its title: the
// user's pick from three mockups, on 29 Oct ("yep A").
function Parents({ trail }: { trail: IssuePageData["trail"] }) {
  return (
    <div {...stylex.props(s.parents)}>
      {trail.map((a) => (<Fragment key={a.slug}><Go to={`/issue/${a.slug}`} {...stylex.props(s.parent)}>{a.title}</Go><span {...stylex.props(s.parentSep)}>›</span></Fragment>))}
    </div>
  );
}

const Chips = observer(function Chips({ p }: { p: IssueRow }) {
  return (
    <div {...stylex.props(chipIcon.chips)}>
      <Pick look="filled" slug={p.slug} field="state" value={p.state} title="Change status  S">
        <span {...sx("icon", chipIcon.icon)} data-field="state"><StateIcon state={p.state} /></span><span className="field-label" data-field="state">{STATE_NAMES[p.state]}</span>
      </Pick>
      <Pick look="filled" unset={p.priority === "none"} slug={p.slug} field="priority" value={p.priority} title="Change priority  P">
        <span {...sx("icon", chipIcon.icon)} data-field="priority"><PrioIcon level={p.priority} /></span><span className="field-label" data-field="priority">{p.priority === "none" ? "Priority" : PRIORITY_NAMES[p.priority]}</span>
      </Pick>
      {p.state === "waiting" && (
        <FieldChip hook="waiting-pick" look="filled" unset={!p.waiting_on} data-slug={p.slug} data-value={p.waiting_on ?? ""} title="Who or what it waits on"
          onClick={(e) => { if (!toggled(e.currentTarget)) waitingMenu(p.waiting_on ?? "", { anchor: e.currentTarget }, (who) => setField(p.slug, "waiting_on", who)); }}>
          {GLYPH.clock}
          <span>{p.waiting_on || "Waiting on"}</span>
        </FieldChip>
      )}
      {Object.entries(p.labels ?? {}).map(([k, v]) => (
        <FieldChip key={k} hook="label-pick" look="filled" data-slug={p.slug} title="Change labels"
          onClick={(e) => { if (!toggled(e.currentTarget)) labelMenu([p.slug], { anchor: e.currentTarget }); }}>
          <LabelDot hue={hue(`${k}:${v}`)} />
          <span>{k}:{v}</span>
        </FieldChip>
      ))}
      {!Object.keys(p.labels ?? {}).length && (
        <FieldChip hook="label-pick" look="filled" unset data-slug={p.slug} title="Add labels"
          onClick={(e) => { if (!toggled(e.currentTarget)) labelMenu([p.slug], { anchor: e.currentTarget }); }}>
          {GLYPH.label}
          <span>Labels</span>
        </FieldChip>
      )}
      {p.due && (
        <FieldChip hook="due-pick" look="filled" data-slug={p.slug} title="Change due date  Shift D"
          onClick={(e) => { if (!toggled(e.currentTarget)) datePicker({ anchor: e.currentTarget, title: "Due date", current: p.due, kinds: ["day"], time: true, set: (t) => setField(p.slug, "due", t ?? "") }); }}>
          <DueChip due={p.due} closed={["done", "dropped"].includes(p.state)} at="chips" />
        </FieldChip>
      )}
      <FieldChip hook="folder-pick" look="filled" unset={!p.folder} data-slug={p.slug} data-value={p.folder ?? ""} title="Pick the folder the issue's session starts in; ~ until you pick one"
        onClick={(e) => { if (!toggled(e.currentTarget)) folderMenu(p.folder ?? "", e.currentTarget, (f) => setFolder(p.slug, f)); }}>
        <svg className="glyph" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3"><path d="M2 4.5c0-.83.67-1.5 1.5-1.5h3l1.5 1.5h4.5c.83 0 1.5.67 1.5 1.5v5.5c0 .83-.67 1.5-1.5 1.5h-9C2.67 13 2 12.33 2 11.5v-7z" /></svg>
        <span>{p.folder || "Folder"}</span>
      </FieldChip>
    </div>
  );
});

function SecHead({ children }: { children: ReactNode }) {
  return <div {...sx("sec-head", s.sectionLabel, foldHead.head, stylex.defaultMarker())}><FoldToggle />{children}</div>;
}

export function IssueId({ id }: { id: string }) {
  return <span {...stylex.props(s.issueId)}>{id}</span>;
}

// Where its session stands, after its id.
const liveWord = (data: IssuePageData, p: IssueRow) => data.session_kind === "interactive" ? "open in a terminal"
  : data.live === "working" ? "working" : ["done", "dropped", "waiting"].includes(p.state) ? "idle" : "your turn";

function Properties({ data, p }: { data: IssuePageData; p: IssueRow }) {
  const live = data.live;
  return (
    <aside {...stylex.props(s.props)}>
      <div {...stylex.props(s.label)}>Properties</div>
      <Pick slug={p.slug} field="state" value={p.state} title="Change status  S">
        <span {...stylex.props(s.propIcon)} data-field="state">{fieldIcon("state", p.state)}</span><span data-field="state">{STATE_NAMES[p.state as State]}</span>
      </Pick>
      <Pick slug={p.slug} field="priority" value={p.priority} title="Change priority  P">
        <span {...stylex.props(s.propIcon)} data-field="priority">{fieldIcon("priority", p.priority)}</span><span data-field="priority">{PRIORITY_NAMES[p.priority as Priority]}</span>
      </Pick>
      {p.state === "waiting" && (
        <>
          {/* Who or what the issue waits on, and since when (issues.STATES). */}
          <div {...stylex.props(s.label, s.labelNext)}>Waiting on</div>
          <PropButton hook="waiting-pick" data-slug={p.slug} data-value={p.waiting_on ?? ""} title="Who or what it waits on"
            onClick={(e) => { if (!toggled(e.currentTarget)) waitingMenu(p.waiting_on ?? "", { anchor: e.currentTarget }, (who) => setField(p.slug, "waiting_on", who)); }}>
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" style={{ color: "var(--text-3)" }} stroke="currentColor" strokeWidth="1.3" strokeLinecap="round"><circle cx="8" cy="8" r="5.75" /><path d="M8 5v3l2 1.25" /></svg>
            <span {...stylex.props(s.cut, !p.waiting_on && s.muted)}>{p.waiting_on || "Who or what?"}</span>
          </PropButton>
          <PropText>{`since ${p.waiting_since_short}${p.waited !== "today" ? ` · ${p.waited}` : ""}`}</PropText>
        </>
      )}
      <div {...stylex.props(s.label, s.labelNext)}>Labels</div>
      <PropButton hook="label-pick" tall data-slug={p.slug} title="Change labels"
        onClick={(e) => { if (!toggled(e.currentTarget)) labelMenu([p.slug], { anchor: e.currentTarget }); }}>
        {Object.keys(p.labels ?? {}).length
          ? <span {...stylex.props(s.propLabels)}>{Object.entries(p.labels ?? {}).map(([k, v]) => (
              <LabelChip key={k} hue={hue(`${k}:${v}`)}>{k}:{v}</LabelChip>))}</span>
          : <><span {...stylex.props(s.mutedIcon)}>{GLYPH.label}</span><span {...stylex.props(s.muted)}>Add labels</span></>}
      </PropButton>
      <div {...stylex.props(s.label, s.labelNext)}>Due date</div>
      <PropButton hook="due-pick" data-slug={p.slug} title="Set due date  Shift D"
        onClick={(e) => { if (!toggled(e.currentTarget)) datePicker({ anchor: e.currentTarget, title: "Due date", current: p.due, kinds: ["day"], time: true, set: (t) => setField(p.slug, "due", t ?? "") }); }}>
        {p.due ? <DueChip due={p.due} closed={["done", "dropped"].includes(p.state)} at="prop" /> : <><span {...stylex.props(s.mutedIcon)}>{GLYPH.calendar}</span><span {...stylex.props(s.muted)}>Set due date</span></>}
      </PropButton>
      <div {...stylex.props(s.label, s.labelNext)}>Works in</div>
      <PropButton hook="folder-pick" data-slug={p.slug} data-value={p.folder ?? ""} title="Pick the folder the issue's session starts in; ~ until you pick one"
        onClick={(e) => { if (!toggled(e.currentTarget)) folderMenu(p.folder ?? "", e.currentTarget, (f) => setFolder(p.slug, f)); }}>
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none"><path d="M2 4.5c0-.83.67-1.5 1.5-1.5h3l1.5 1.5h4.5c.83 0 1.5.67 1.5 1.5v5.5c0 .83-.67 1.5-1.5 1.5h-9C2.67 13 2 12.33 2 11.5v-7z" style={{ stroke: "var(--text-3)" }} strokeWidth="1.2" /></svg>
        <span {...stylex.props(s.cut)}>{p.folder || "~"}</span>
      </PropButton>
      {p.link && (<><div {...stylex.props(s.label, s.labelNext)}>Link</div><PropText><a {...stylex.props(s.propLink)} href={p.link}>{p.link.split("/").pop()}</a></PropText></>)}
      {/* Where its session said the work landed, unless that is the pull request the Link above already is. */}
      {data.landed && !(p.link && data.landed.includes(p.link)) && (
        <><div {...stylex.props(s.label, s.labelNext)}>Landed</div><PropText wrap>{data.landed.replace(/`/g, "")}</PropText></>
      )}
      {p.session && (
        <>
          {/* Opening it in kitty instead is in the … menu. */}
          <div {...stylex.props(s.label, s.labelNext)}>Session</div>
          <PropText><code>{p.session.slice(0, 8)}</code> <span {...stylex.props(s.live, live === "working" && s.working, live === "idle" && s.idle)}>{liveWord(data, p)}</span></PropText>
        </>
      )}
    </aside>
  );
}

const chipIcon = stylex.create({
  chips: {
    display: { default: "none", "@container (max-width: 819px)": "flex" }, flexWrap: "wrap", gap: space["--space-6"],
    marginTop: -4, marginInline: 0, marginBottom: space["--space-24"],
  },
  icon: { display: "inline-flex" },
});

const narrow = "@container (max-width: 819px)";
const small = "@media (max-width: 900px)";

const s = stylex.create({
  issue: {
    display: "grid",
    gridTemplateColumns: { default: "minmax(0, 1fr) 272px", [small]: "1fr", [narrow]: "minmax(0, 1fr)" },
    columnGap: { default: 48, [small]: 24 },
    rowGap: { default: 48, [small]: 24, [narrow]: { default: 16, [small]: 24 } },
    maxWidth: 1040,
    marginBlock: 0,
    marginInline: "auto",
    paddingTop: 32,
    paddingInline: space["--space-24"],
    paddingBottom: 0,
  },
  pane: { containerType: "inline-size" },
  main: { minWidth: 0 },
  side: {
    display: { default: null, [small]: "contents", [narrow]: "contents" },
    position: "sticky",
    top: 32,
    alignSelf: "start",
  },
  acts: {
    display: "flex",
    justifyContent: "flex-end",
    gap: space["--space-6"],
    order: { default: null, [small]: -1, [narrow]: -1 },
    marginBottom: { default: space["--space-24"], [small]: 0, [narrow]: 0 },
  },
  act: { flex: "none" },
  parents: {
    display: "flex",
    alignItems: "center",
    gap: space["--space-6"],
    minWidth: 0,
    marginTop: 0,
    marginInline: 0,
    marginBottom: 6,
    fontFamily: type["--font"],
    fontSize: type["--font-size-sm"],
    fontWeight: type["--weight-regular"],
    lineHeight: "20px",
    color: color["--text-3"],
  },
  parent: {
    minWidth: 0,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
    textDecorationLine: "none",
    color: { default: color["--text-3"], ":hover": color["--text-1"] },
  },
  parentSep: { flex: "none", color: color["--text-4"] },
  sectionLabel: {
    display: "flex",
    alignItems: "center",
    gap: space["--space-8"],
    marginTop: 32,
    marginInline: 0,
    marginBottom: space["--space-8"],
    fontSize: type["--font-size-lg"],
    fontWeight: type["--weight-semibold"],
    color: color["--text-1"],
  },
  flush: { marginTop: 0 },
  review: {
    marginTop: 0,
    marginInline: 0,
    marginBottom: space["--space-24"],
    paddingBlock: 14,
    paddingInline: space["--space-16"],
    borderWidth: 1,
    borderStyle: "solid",
    borderColor: color["--border-3"],
    borderRadius: radius["--radius-card"],
    backgroundColor: color["--bg-raised"],
  },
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
  files: { display: "flex", flexDirection: "column", gap: space["--space-2"], marginBottom: space["--space-12"], marginInline: -8 },
  file: {
    display: "flex",
    alignItems: "center",
    gap: space["--space-12"],
    paddingBlock: space["--space-6"],
    paddingInline: space["--space-8"],
    borderRadius: radius["--radius-field"],
    backgroundColor: { default: "transparent", ":hover": color["--bg-hover"] },
    textDecorationLine: "none",
    color: "inherit",
  },
  fileThumb: {
    flex: "none",
    width: 56,
    height: 40,
    boxSizing: "border-box",
    objectFit: "cover",
    objectPosition: "top left",
    borderWidth: "0.5px",
    borderStyle: "solid",
    borderColor: color["--border-shot"],
    borderRadius: radius["--radius-control"],
    backgroundColor: color["--bg-panel"],
  },
  fileName: { flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", fontSize: type["--font-size-sm"], fontWeight: type["--weight-medium"], color: color["--text-1"] },
  fileWhen: { flex: "none", fontSize: type["--font-size-xs"], color: color["--text-4"] },
  rule: { height: 0, marginBlock: space["--space-24"], marginInline: 0, borderWidth: 0, borderTopWidth: "0.5px", borderTopStyle: "solid", borderTopColor: color["--border-2"] },
  props: { display: { default: null, [narrow]: "none" }, fontSize: type["--font-size-sm"] },
  label: { marginTop: 0, marginInline: 0, marginBottom: space["--space-8"], fontSize: type["--font-size-sm"], fontWeight: type["--weight-medium"], color: color["--text-3"] },
  labelNext: { marginTop: space["--space-24"] },
  propIcon: { display: "inline-flex", alignItems: "center", justifyContent: "center" },
  mutedIcon: { display: "inline-flex", color: color["--text-3"] },
  muted: { color: color["--text-3"] },
  cut: { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
  propLabels: { display: "flex", flexWrap: "wrap", gap: space["--space-6"], paddingBlock: space["--space-4"], paddingInline: 0 },
  propLink: {
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
    textDecorationLine: "none",
    color: { default: color["--text-1"], ":hover": color["--link"] },
  },
  live: { fontSize: type["--font-size-xs"], color: color["--text-3"] },
  working: {
    display: "flex",
    alignItems: "center",
    gap: space["--space-8"],
    margin: 0,
    fontSize: type["--font-size-sm"],
    color: color["--text-running"],
  },
  idle: { color: color["--text-done"] },
  issueId: { marginRight: space["--space-6"] },
});
