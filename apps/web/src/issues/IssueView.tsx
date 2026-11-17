// An issue, as its page shows it (templates/issue_view.html); the Inbox's right pane shows the same. Its actions sit in
// a row over its Properties (Actions), and its status shows once, in Properties, where a click changes it. Open chat
// opens the issue as its chat, in the middle, its issue in its head, and hides once the chat is open. Ctrl+Enter
// presses the step and I opens the chat, as the buttons' tooltips say.
import { observable, runInAction } from "mobx";
import { observer } from "mobx-react-lite";
import { Fragment, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { post, said } from "../api/http";
import { go, Go } from "../app/nav";
import { Threads } from "./Threads";
import { PRIORITY_NAMES, STATE_NAMES, type Field, type IssueRow, type Priority, type State, type TreeRow } from "../lib/desk";
import { keyOf } from "../lib/keys";
import { fieldIcon, GLYPH, GO_CHEVRON, MORE_ICON, PrioIcon, StateIcon, TRIANGLE } from "../ui/icons";
import { toggled } from "../ui/menu";
import { showFolded } from "../ui/folds";
import { toast } from "../ui/toast";
import { reloadPages, ui } from "../store/ui";
import { issues } from "../store/issues";
import { copy, setField, setFolder } from "./actions";
import { openSession } from "../sessions/Dock";
import { teamPath } from "../frame/open";
import { actionsMenu, fieldMenu, folderMenu, milestoneMenu, projectPicker, teamPicker, waitingMenu } from "./menus";
import { datePicker } from "../ui/datepicker";
import { DueChip } from "./Tree";
import { tagMenu } from "./tags";
import { painted } from "./painted";
import { Tree } from "./Tree";
import { Steps, type PlanStep } from "./Steps";
import { Description } from "../editor/Description";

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
  team: { slug: string; title: string } | null;
  project: { slug: string; title: string; status: string } | null;
  milestone: string | null; // its title
  trail: { slug: string; title: string }[];
  kids: TreeRow[];
  progress: [number, number];
  screens: Screen[]; // the screens a UI change touched, from the issue's screens/ folder
  plan: string; // the Plan, as Markdown, or ""
  plan_card: [string, string] | null; // the Plan drawn, above its "### Details" and under it, as its chat shows it
  context_html: string; // the Context drawn, which its chat opens on, folded
  result: string; // an older issue's Result, as Markdown, or ""
  result_html: string;
  card: [string, string] | null; // that Result drawn, its card and its write-up, when it has a "### Details"
  reviewing: boolean; // every step done and its session said how the work lands: Approve shows
  session_kind: string | null;
  live: string;
  step: { text: string; button: StepButton | null };
  landed: string | null; // in done, where its session said the work landed
  lands: { steps: string[]; landed?: string } | null; // while Approve shows, the steps it runs, as its session gave them
  plan_steps: PlanStep[] | null; // its steps, which its session sets and ticks
}

const Html = ({ className, html }: { className: string; html: string }) => (
  <div className={className} dangerouslySetInnerHTML={{ __html: html }} />
);

const Fold = () => (
  <button className="sec-toggle" type="button" aria-label="Collapse section" aria-expanded="true">{TRIANGLE}</button>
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
  // From the Inbox, Approve moves on as Linear does: the next notification opens, and a toast says what happened
  // (app.ts, onward).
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
export const IssueView = observer(function IssueView({ data, inInbox = false, parents = true }: { data: IssuePageData; inInbox?: boolean; parents?: boolean }) {
  const { p, step, steps, skip, setSkip, trust, act } = useStep(data, inInbox);

  useLayoutEffect(() => showFolded());

  return (
    <>
      <div className="issue" data-slug={p.slug} data-state={p.state} data-priority={p.priority} data-parent={p.parent ?? ""}
        {...(p.session ? { "data-session": p.session.slice(0, 8) } : {})}>
        <div>
          {parents && data.trail.length > 0 && <Parents trail={data.trail} />}
          <Title title={p.title} save={(t) => setField(p.slug, "title", t)} />
          <Chips p={p} team={data.team} project={data.project} milestone={data.milestone} />
          {/* Once every step is done, what Approve runs comes first, right under the title. The last step's report, in the chat, says
              what the work is; an older issue's Result stays below, with its document. */}
          {data.reviewing && steps && (
            <div className="review">
              <div className="section-label" style={{ marginTop: 0 }}>Review</div>
              <Lands steps={steps} skip={skip} setSkip={setSkip} />
              <Screens slug={p.slug} screens={data.screens} />
            </div>
          )}
          {/* The screens it changed, before beside after, which its review shows too; none when it changed none. */}
          {!(data.reviewing && steps) && data.screens.length > 0 && (
            <section className="sec" data-sec="screens">
              <div className="section-label sec-head"><Fold />Screens</div>
              <div className="sec-body"><Screens slug={p.slug} screens={data.screens} /></div>
            </section>
          )}
          {/* Its steps, the work's map, above its document. */}
          {data.plan_steps && data.plan_steps.length > 0 && (
            <section className="sec" data-sec="steps">
              <div className="section-label sec-head"><Fold />Steps</div>
              <div className="sec-body"><Steps steps={data.plan_steps} /></div>
            </section>
          )}
          {/* The issue's one document: its Context, then its Plan, which its session writes through the API, and an
              older issue's Result. Then the
              sub-issues, which the agent files, so the section shows only once there is one (Add sub-issue is in the ⋯
              menu). */}
          <Description key={p.slug} body={data.body} html={data.body_html} save={(t, base) => setField(p.slug, "body", t, base)} />
          {data.kids.length > 0 && (
            <section className="sec" data-sec="sub-issues">
              <div className="section-label sec-head"><Fold />Sub-issues
                {data.progress[1] > 0 && <span className="pill">{`${data.progress[0]}/${data.progress[1]} done`}</span>}
              </div>
              <div className="sec-body"><Tree items={data.kids} /></div>
            </section>
          )}
        </div>
        <div className="issue-side">
          <Actions p={p} step={step} trust={trust} act={act} />
          <Properties data={data} p={p} />
        </div>
      </div>
    </>
  );
});

// Each screen a UI change touched, its before beside its after; a screen with only an after is new, with only a before
// removed, and shows alone. Each opens full size in a tab.
export function Screens({ slug, screens }: { slug: string; screens: Screen[] }) {
  if (!screens.length) return null;
  const shot = (name: string, label: string, key: string) => {
    const href = `/issue/${slug}/screens/${name}`;
    return (
      <a className="screen-shot" href={href} target="_blank" rel="noreferrer" key={label}>
        <span className="screen-label">{label}</span>
        <img src={href} alt={`${key}, ${label}`} />
      </a>
    );
  };
  return (
    <div className="screens">
      {screens.map((s) => (
        <div className="screen" key={s.key}>
          <div className="screen-name">{s.key.replace(/-/g, " ")}{!s.before && <span className="pill">new</span>}{!s.after && <span className="pill">removed</span>}</div>
          <div className="screen-pair">
            {s.before && shot(s.before, "Before", s.key)}
            {s.after && shot(s.after, "After", s.key)}
          </div>
        </div>
      ))}
    </div>
  );
}

// The issue's actions, in a row over its Properties, as Linear's issue has Copy issue URL and its kin: Copy link, a quiet
// Open chat whenever the chat is not the step, and last the step, the one primary button.
function Actions({ p, step, trust, act }: {
  p: IssueRow; step: IssuePageData["step"]; trust: boolean; act: (action: string) => void;
}) {
  const session = p.session, chat = session ? () => openSession(session, p.slug) : null;
  return (
    <div className="issue-acts">
      <button className="act" type="button" title="Copy link" onClick={() => copy(`${location.origin}/issue/${p.slug}`, "Link copied")}>{GLYPH.link}</button>
      {chat && !step.button?.chat && <button className="act open-chat" type="button" title="Open the issue's chat  I" onClick={chat}>{GLYPH.chat}</button>}
      <StepButtons p={p} step={step} trust={trust} act={act} chat={chat} />
    </div>
  );
}

// The step, the one primary button, which Ctrl Enter presses (Frame.tsx): over the issue's Properties, and at the
// right of its chat's head, which passes no chat, so that a step said in the chat shows none.
export function StepButtons({ p, step, trust, act, chat }: {
  p: IssueRow; step: IssuePageData["step"]; trust: boolean; act: (action: string) => void; chat: (() => void) | null;
}) {
  const b = step.button;
  return (
    <>
      {trust ? (
        <button className="primary step" type="button" title="Tells Claude Code to trust this folder, as accepting its prompt does"
          onClick={() => act("trust")}>Trust folder</button>
      ) : b?.chat ? chat && (
        <button className="primary step open-chat" type="button" title={stepTip("Open the issue's chat  Ctrl Enter or O", step.text, p.state)}
          onClick={chat}>Open chat</button>
      ) : b && (
        <button className="primary step" type="button" disabled={b.disabled} title={b.disabled ? undefined : stepTip(`${b.label}  Ctrl Enter`, step.text, p.state)}
          onClick={() => act(b.action!)}>{b.label}</button>
      )}
    </>
  );
}

// What Approve runs to land the work, as the issue's session said (land.ts, Lands), each ticked: untick one to skip it.
// Ticks as Linear's checklist draws them in a description; a step left out reads dimmed and struck through.
export function Lands({ steps, skip, setSkip, action }: { steps: string[]; skip: number[]; setSkip: (skip: number[]) => void; action?: ReactNode }) {
  if (!steps.length) return <p className="review-lands muted">Nothing to land: Approve marks it done.</p>;
  return (
    <div className="review-lands">
      <div className="review-lands-head">Approve runs{action}</div>
      <ul>
        {steps.map((step, n) => {
          const on = !skip.includes(n);
          return (
            <li key={n} className={on ? undefined : "skip"}>
              <label title={on ? "Untick to skip this step" : "Tick to run this step"}>
                <input type="checkbox" checked={on} onChange={() => setSkip(on ? [...skip, n] : skip.filter((x) => x !== n))} />
                <code>{step}</code>
              </label>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

// A pick button: opens the status or priority menu under itself.
function Pick({ className, slug, field, value, title, children }: { className: string; slug: string; field: Field; value: string; title: string; children: ReactNode }) {
  return (
    <button className={className} type="button" data-slug={slug} data-field={field} {...{ [`data-${field}`]: value }} title={title}
      onClick={(e) => { if (!toggled(e.currentTarget)) fieldMenu(slug, field, value, { anchor: e.currentTarget }); }}>
      {children}
    </button>
  );
}

// An issue's status at the head of its chat, before its title, as an issue's row in a list starts with it: its icon
// alone, a quiet chip filled only under the mouse, that opens the menu it opens on the issue's page. Its priority and
// team live in the details under the head, with P and Ctrl ⇧ M ("looks valid", the user, 28 Oct).
export const HeadStatus = observer(function HeadStatus({ issue }: { issue: IssueRow }) {
  const p = painted(issue);
  return (
    <Pick className="field-chip pick head-status" slug={p.slug} field="state" value={p.state} title={`${STATE_NAMES[p.state]}: change status  S`}>
      <span className="icon" data-field="state"><StateIcon state={p.state} /></span>
    </Pick>
  );
});

// Its parents, the farthest first, each a link, as the issue page's crumb has them without its team and its title: the
// user's pick from three mockups, on 29 Oct ("yep A").
function Parents({ trail }: { trail: IssuePageData["trail"] }) {
  return (
    <div className="issue-parents">
      {trail.map((a) => (<Fragment key={a.slug}><Go to={`/issue/${a.slug}`}>{a.title}</Go><span className="sep">›</span></Fragment>))}
    </div>
  );
}

// The issue's details, dropped open under its chat's head by the ⌄ beside its title, or ], pushing the chat down (the
// user's pick from two mockups, "A", 1 Nov): its parents, its properties as chips, its sub-issues, then its session,
// branch and date and Copy link. The rest of its page is in the chat itself.
export const IssueDetails = observer(function IssueDetails({ data }: { data: IssuePageData }) {
  const p = painted(data.issue);
  return (
    <div className="issue-details">
      {data.trail.length > 0 && <Parents trail={data.trail} />}
      <Chips p={p} team={data.team} project={data.project} milestone={data.milestone} />
      {data.kids.length > 0 && (
        <div className="details-kids">
          <div className="details-label">Sub-issues{data.progress[1] > 0 && <span className="pill">{`${data.progress[0]}/${data.progress[1]} done`}</span>}</div>
          <Tree items={data.kids} />
        </div>
      )}
      <Threads slug={p.slug} />
      <div className="details-meta">
        {p.session && <span>Session <code>{p.session.slice(0, 8)}</code> <span className={`live ${data.live}`}>{liveWord(data, p)}</span></span>}
        <span>Opened {p.created_short}</span>
        {p.link && <span>Link <a href={p.link}>{p.link.split("/").pop()}</a></span>}
        {/* Where its session said the work landed, unless that is the pull request the Link already is. */}
        {data.landed && !(p.link && data.landed.includes(p.link)) && <span className="landed">Landed {data.landed.replace(/`/g, "")}</span>}
        {/* and the issue's Actions, which its page has in its top bar */}
        <span className="details-acts">
          <button type="button" title="Copy link" onClick={() => copy(`${location.origin}/issue/${p.slug}`, "Link copied")}>{GLYPH.link}</button>
          <button type="button" title="Actions" onClick={(e) => { if (!toggled(e.currentTarget)) actionsMenu(p, { anchor: e.currentTarget }, p.slug); }}>{MORE_ICON}</button>
        </span>
      </div>
    </div>
  );
});

// A set project or milestone opens where it lives rather than its picker, since one is seldom changed once set ("honestly
// i never edit project", the user, 29 Oct): Shift P and Shift M change it, as their tooltips say. A milestone opens on its
// project's Issues, grouped by milestone, at its group (ProjectPage's ProjectIssues). An empty one opens its picker.
const projectPath = (slug: string) => `/project/${slug}`;
const milestonePath = (project: string, id: string) => `/project/${project}/issues?group=milestone#${encodeURIComponent(id)}`;
const OPEN_PROJECT = "Open the project\nChange project  Shift P", OPEN_MILESTONE = "Open the milestone\nChange milestone  Shift M";

// Linear's Inbox has no room for the Properties column in a pane under 820px, so it shows them as chips here
// instead (desk.css), and so do an issue's details under its chat's head; each does what its row in the column does.
const Chips = observer(function Chips({ p, team, project, milestone }: { p: IssueRow; team: { slug: string; title: string } | null; project: { slug: string; title: string } | null; milestone: string | null }) {
  return (
    <div className="chips">
      <Pick className="field-chip pick" slug={p.slug} field="state" value={p.state} title="Change status  S">
        <span className="icon" data-field="state"><StateIcon state={p.state} /></span><span className="field-label" data-field="state">{STATE_NAMES[p.state]}</span>
      </Pick>
      <button className={`field-chip team-pick${p.team ? "" : " unset"}`} type="button" data-slug={p.slug} data-value={p.team ?? ""} title="Move to a different team  Ctrl ⇧ M"
        onClick={(e) => { if (!toggled(e.currentTarget)) teamPicker(p.team, { anchor: e.currentTarget }, (value) => setField(p.slug, "team", value)); }}>
        {GLYPH.team}
        <span>{team ? team.title : "Team"}</span>
      </button>
      <Pick className={`field-chip pick${p.priority === "none" ? " unset" : ""}`} slug={p.slug} field="priority" value={p.priority} title="Change priority  P">
        <span className="icon" data-field="priority"><PrioIcon level={p.priority} /></span><span className="field-label" data-field="priority">{p.priority === "none" ? "Priority" : PRIORITY_NAMES[p.priority]}</span>
      </Pick>
      {p.state === "waiting" && (
        <button className={`field-chip waiting-pick${p.waiting_on ? "" : " unset"}`} type="button" data-slug={p.slug} data-value={p.waiting_on ?? ""} title="Who or what it waits on"
          onClick={(e) => { if (!toggled(e.currentTarget)) waitingMenu(p.slug, p.waiting_on ?? "", { anchor: e.currentTarget }); }}>
          <svg className="glyph" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round"><circle cx="8" cy="8" r="5.75" /><path d="M8 5v3l2 1.25" /></svg>
          <span>{p.waiting_on || "Waiting on"}</span>
        </button>
      )}
      {p.project ? (
        <Go className="field-chip project-chip" to={projectPath(p.project)} data-slug={p.slug} data-value={p.project} title={OPEN_PROJECT}>
          {GLYPH.project}
          <span>{project ? project.title : p.project}</span>
        </Go>
      ) : (
        <button className="field-chip project-chip unset" type="button" data-slug={p.slug} data-value="" title="Set project  Shift P"
          onClick={(e) => { if (!toggled(e.currentTarget)) projectPicker(null, p.team, { anchor: e.currentTarget }, (value) => setField(p.slug, "project", value)); }}>
          {GLYPH.project}
          <span>Project</span>
        </button>
      )}
      {p.project && (p.milestone ? (
        <Go className="field-chip milestone-pick" to={milestonePath(p.project, p.milestone)} data-slug={p.slug} title={OPEN_MILESTONE}>
          {GLYPH.milestone}
          <span>{milestone ?? "Milestone"}</span>
        </Go>
      ) : (
        <button className="field-chip milestone-pick unset" type="button" data-slug={p.slug} title="Set milestone  Shift M"
          onClick={(e) => { if (!toggled(e.currentTarget)) milestoneMenu(p.project, null, { anchor: e.currentTarget }, (id) => setField(p.slug, "milestone", id)); }}>
          {GLYPH.milestone}
          <span>Milestone</span>
        </button>
      ))}
      {Object.entries(p.tags ?? {}).map(([k, v]) => (
        <button key={k} className="field-chip tag-pick" type="button" data-slug={p.slug} title="Change tags"
          onClick={(e) => { if (!toggled(e.currentTarget)) tagMenu(p.slug, e.currentTarget); }}>
          {GLYPH.label}
          <span>{k}:{v}</span>
        </button>
      ))}
      {!Object.keys(p.tags ?? {}).length && (
        <button className="field-chip tag-pick unset" type="button" data-slug={p.slug} title="Add tags"
          onClick={(e) => { if (!toggled(e.currentTarget)) tagMenu(p.slug, e.currentTarget); }}>
          {GLYPH.label}
          <span>Tags</span>
        </button>
      )}
      {p.due && (
        <button className="field-chip due-pick" type="button" data-slug={p.slug} title="Change due date  Shift D"
          onClick={(e) => { if (!toggled(e.currentTarget)) datePicker({ anchor: e.currentTarget, title: "Due date", current: p.due, kinds: ["day"], set: (t) => setField(p.slug, "due", t ?? "") }); }}>
          <DueChip due={p.due} closed={["done", "dropped"].includes(p.state)} />
        </button>
      )}
      <button className={`field-chip folder-pick${p.folder ? "" : " unset"}`} type="button" data-slug={p.slug} data-value={p.folder ?? ""} title="Pick the folder the issue's session starts in; ~ until you pick one"
        onClick={(e) => { if (!toggled(e.currentTarget)) folderMenu(p.folder ?? "", e.currentTarget, (f) => setFolder(p.slug, f)); }}>
        <svg className="glyph" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3"><path d="M2 4.5c0-.83.67-1.5 1.5-1.5h3l1.5 1.5h4.5c.83 0 1.5.67 1.5 1.5v5.5c0 .83-.67 1.5-1.5 1.5h-9C2.67 13 2 12.33 2 11.5v-7z" /></svg>
        <span>{p.folder || "Folder"}</span>
      </button>
    </div>
  );
});

// Where its session stands, after its id.
const liveWord = (data: IssuePageData, p: IssueRow) => data.session_kind === "interactive" ? "open in a terminal"
  : data.live === "working" ? "working" : ["done", "dropped", "waiting"].includes(p.state) ? "idle" : "your turn";

function Properties({ data, p }: { data: IssuePageData; p: IssueRow }) {
  const live = data.live;
  return (
    <aside className="props">
      <div className="label">Properties</div>
      <Pick className="prop pick" slug={p.slug} field="state" value={p.state} title="Change status  S">
        <span className="icon" data-field="state">{fieldIcon("state", p.state)}</span><span className="field-label" data-field="state">{STATE_NAMES[p.state as State]}</span>
      </Pick>
      {/* Linear's team row, under the status (desk.css), with a › to the team while the mouse is on it. Linear's opens the
          team's overview, which desk has not, so it opens on its issues, as O then T does. */}
      <div className="prop-go">
        <button className="prop team-pick" type="button" data-slug={p.slug} data-value={p.team ?? ""} title="Move to a different team  Ctrl ⇧ M"
          onClick={(e) => { if (!toggled(e.currentTarget)) teamPicker(p.team, { anchor: e.currentTarget }, (value) => setField(p.slug, "team", value)); }}>
          <span className="muted-icon">{GLYPH.team}</span>
          <span className={data.team ? undefined : "muted"}>{data.team?.title ?? "Add to team"}</span>
        </button>
        {data.team && <Go className="go" to={teamPath(data.team.slug)} aria-label="Open the team">{GO_CHEVRON}</Go>}
      </div>
      <Pick className="prop pick" slug={p.slug} field="priority" value={p.priority} title="Change priority  P">
        <span className="icon" data-field="priority">{fieldIcon("priority", p.priority)}</span><span className="field-label" data-field="priority">{PRIORITY_NAMES[p.priority as Priority]}</span>
      </Pick>
      {p.state === "waiting" && (
        <>
          {/* Who or what the issue waits on, and since when (issues.STATES). */}
          <div className="label">Waiting on</div>
          <button className="prop waiting-pick" type="button" data-slug={p.slug} data-value={p.waiting_on ?? ""} title="Who or what it waits on"
            onClick={(e) => { if (!toggled(e.currentTarget)) waitingMenu(p.slug, p.waiting_on ?? "", { anchor: e.currentTarget }); }}>
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" style={{ color: "var(--text-3)" }} stroke="currentColor" strokeWidth="1.3" strokeLinecap="round"><circle cx="8" cy="8" r="5.75" /><path d="M8 5v3l2 1.25" /></svg>
            <span className={p.waiting_on ? undefined : "muted"}>{p.waiting_on || "Who or what?"}</span>
          </button>
          <div className="prop static muted">{`since ${p.waiting_since_short}${p.waited !== "today" ? ` · ${p.waited}` : ""}`}</div>
        </>
      )}
      <div className="label">Project</div>
      {p.project ? (
        <Go className="prop project-pick-menu" to={projectPath(p.project)} data-slug={p.slug} data-value={p.project} title={OPEN_PROJECT}>
          <span className="muted-icon">{GLYPH.project}</span>
          <span>{data.project?.title ?? p.project}</span>
        </Go>
      ) : (
        <button className="prop project-pick-menu" type="button" data-slug={p.slug} data-value="" title="Set project  Shift P"
          onClick={(e) => { if (!toggled(e.currentTarget)) projectPicker(null, p.team, { anchor: e.currentTarget }, (value) => setField(p.slug, "project", value)); }}>
          <span className="muted-icon">{GLYPH.project}</span>
          <span className="muted">Add to project</span>
        </button>
      )}
      {p.project && (p.milestone ? (
        <Go className="prop milestone-pick" to={milestonePath(p.project, p.milestone)} data-slug={p.slug} title={OPEN_MILESTONE}>
          <span className="muted-icon">{GLYPH.milestone}</span>
          <span>{data.milestone ?? "Milestone"}</span>
        </Go>
      ) : (
        <button className="prop milestone-pick" type="button" data-slug={p.slug} title="Set milestone  Shift M"
          onClick={(e) => { if (!toggled(e.currentTarget)) milestoneMenu(p.project, null, { anchor: e.currentTarget }, (id) => setField(p.slug, "milestone", id)); }}>
          <span className="muted-icon">{GLYPH.milestone}</span>
          <span className="muted">Add to milestone</span>
        </button>
      ))}
      <div className="label">Due date</div>
      <button className="prop due-pick" type="button" data-slug={p.slug} title="Set due date  Shift D"
        onClick={(e) => { if (!toggled(e.currentTarget)) datePicker({ anchor: e.currentTarget, title: "Due date", current: p.due, kinds: ["day"], set: (t) => setField(p.slug, "due", t ?? "") }); }}>
        {p.due ? <DueChip due={p.due} closed={["done", "dropped"].includes(p.state)} /> : <><span className="muted-icon">{GLYPH.calendar}</span><span className="muted">Set due date</span></>}
      </button>
      <div className="label">Works in</div>
      <button className="prop folder-pick" type="button" data-slug={p.slug} data-value={p.folder ?? ""} title="Pick the folder the issue's session starts in; ~ until you pick one"
        onClick={(e) => { if (!toggled(e.currentTarget)) folderMenu(p.folder ?? "", e.currentTarget, (f) => setFolder(p.slug, f)); }}>
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none"><path d="M2 4.5c0-.83.67-1.5 1.5-1.5h3l1.5 1.5h4.5c.83 0 1.5.67 1.5 1.5v5.5c0 .83-.67 1.5-1.5 1.5h-9C2.67 13 2 12.33 2 11.5v-7z" style={{ stroke: "var(--text-3)" }} strokeWidth="1.2" /></svg>
        <span>{p.folder || "~"}</span>
      </button>
      {p.link && (<><div className="label">Link</div><div className="prop static"><a href={p.link}>{p.link.split("/").pop()}</a></div></>)}
      {/* Where its session said the work landed, unless that is the pull request the Link above already is. */}
      {data.landed && !(p.link && data.landed.includes(p.link)) && (
        <><div className="label">Landed</div><div className="prop static landed">{data.landed.replace(/`/g, "")}</div></>
      )}
      {p.session && (
        <>
          {/* What Open chat opens. Opening it in kitty instead is in the … menu. */}
          <div className="label">Session</div>
          <div className="prop static"><code>{p.session.slice(0, 8)}</code> <span className={`live ${live}`}>{liveWord(data, p)}</span></div>
        </>
      )}
    </aside>
  );
}

// Enter during composition belongs to the input method, not to the editor.
export function useEditorKeys(isSave: (e: React.KeyboardEvent, k: string) => boolean, finish: (keep: boolean) => void) {
  const s = useRef({ composing: false, escDown: false });
  return {
    onCompositionStart: () => { s.current.composing = true; },
    onCompositionEnd: () => { s.current.composing = false; },
    onKeyDown: (e: React.KeyboardEvent) => {
      const k = keyOf(e);
      if (k === "Escape") s.current.escDown = true;
      if (e.nativeEvent.isComposing || s.current.composing) return;
      if (k === "Escape") { e.preventDefault(); e.stopPropagation(); finish(false); }
      else if (isSave(e, k)) { e.preventDefault(); finish(true); }
    },
    onKeyUp: (e: React.KeyboardEvent) => {
      if (keyOf(e) === "Escape" && !s.current.escDown) finish(false);
      s.current.escDown = false;
    },
  };
}

// The title, an issue's, a project's or a chat's, editable where it is, as Linear's: Enter or clicking away saves, Esc
// leaves it as it was. A chat's stays on one line in its head (line).
export function Title({ title, save, line = false }: { title: string; save: (title: string) => unknown; line?: boolean }) {
  const [value, setValue] = useState(title);
  const box = useRef<HTMLTextAreaElement & HTMLInputElement>(null);
  const done = useRef(true);
  useEffect(() => { if (done.current) setValue(title); }, [title]);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el || line) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  });
  function finish(keep: boolean) {
    if (done.current) return;
    done.current = true;
    ui.setEditing(false);
    const next = value.trim().replace(/\s+/g, " ");
    if (keep && next && next !== title) save(next);
    else setValue(title);
    box.current?.blur();
  }
  const keys = useEditorKeys((_e, k) => k === "Enter", finish);
  const props = {
    ref: box, className: "title", value, "aria-label": "Title", spellCheck: false,
    onChange: (e: React.ChangeEvent<HTMLTextAreaElement | HTMLInputElement>) => setValue(e.target.value.replace(/\n/g, " ")),
    onFocus: () => { done.current = false; ui.setEditing(true); }, onBlur: () => finish(true), ...keys,
  };
  return line ? <input {...props} title="Rename" /> : <textarea rows={1} {...props} />;
}
