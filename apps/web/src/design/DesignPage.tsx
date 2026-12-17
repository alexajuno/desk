import * as stylex from "@stylexjs/stylex";
import { observer } from "mobx-react-lite";
import { type ReactNode, useLayoutEffect, useRef, useState } from "react";
import { PRIORITIES, STATES } from "../lib/desk";
import { dayText } from "../lib/periods";
import { look } from "../settings/choices";
import { BareButton } from "../ui/BareButton";
import { BarPill } from "../ui/BarPill";
import { Button } from "../ui/Button";
import { CodeBlock } from "../ui/CodeBlock";
import { Checkbox } from "../ui/Checkbox";
import { DueChip, FieldChip, LabelChip, LabelDot, Pill, type Hue } from "../ui/Chip";
import { CheckChip } from "../ui/CheckChip";
import { FoldToggle, foldHead } from "../ui/FoldToggle";
import { FilterField } from "../ui/FilterField";
import { IconButton } from "../ui/IconButton";
import { Tick as TodoTick } from "../ui/Tick";
import { AgentMark } from "../ui/AgentMark";
import { Toggle } from "../ui/Toggle";
import { linkBar, LinkBarButton, LinkField } from "../ui/LinkBar";
import { LiveDot, SessionDots } from "../ui/LiveDot";
import { Bar, BarCrumb, BarLink, BarMore, BarSep, BarTitle, Scroll } from "../ui/Page";
import { PropButton, PropText } from "../ui/Prop";
import { RingButton } from "../ui/RingButton";
import { Notice, NoticeLines, NoticeMark } from "../ui/Notice";
import { GroupHead, Row, RowDate, RowIcon, RowTitle, Spacer, TreeList } from "../ui/Row";
import { ShowLinesButton } from "../ui/ShowLinesButton";
import { CommandInput } from "../ui/CommandInput";
import { FilterChip } from "../ui/FilterChip";
import { PanelSearch } from "../ui/PanelSearch";
import { QuietButton } from "../ui/QuietButton";
import { Segment } from "../ui/Segment";
import { SelectButton } from "../ui/SelectButton";
import { SettingCard, SettingInput, SettingPick, SettingRow } from "../ui/Setting";
import { NavCount, NavItem, NavLabel, NavTitle } from "../ui/Side";
import { StatusItem, StatusName, StatusText, StatusWord } from "../ui/StatusItem";
import { Switch, SwitchLabel } from "../ui/Switch";
import { TextField } from "../ui/TextField";
import { Title } from "../ui/Title";
import { DatePick } from "../ui/datepicker";
import { AskOption, AskOther } from "../ui/Ask";
import { ChatPill } from "../ui/ChatPill";
import { ComposerFoot, ComposerFrame, ComposerSpacer, ComposerText, composerArea } from "../ui/Composer";
import { FileButton } from "../ui/FileButton";
import { FoldHead, StepBusy, StepLine, StepName, StepState, StepWhat } from "../ui/Fold";
import { FootChip } from "../ui/FootChip";
import { FootPill } from "../ui/FootPill";
import { HeadTab } from "../ui/HeadTab";
import { PickHead, PickHint, PickId, PickLabel, PickList, PickRow, PickTitle } from "../ui/Picks";
import { RoundButton } from "../ui/RoundButton";
import { Thumb } from "../ui/Thumb";
import { BarButton } from "../ui/BarButton";
import { RunRow } from "../ui/RunRow";
import { MenuBox, MenuFoot, MenuFootButton, type MenuItem, MenuItems, MenuList, menuFootKbd } from "../ui/menu";
import { Toast } from "../ui/toast";
import { tipSample } from "../ui/tooltip";
import {
  BELL, BELL_OFF, CHATS_ICON, RailIcon, CHEVRON, EXTENSIONS_ICON, GLYPH, INBOX_ICON, ISSUES_ICON, MORE_ICON, PLUS, PrioIcon, Ring,
  StateIcon, TICK, TRIANGLE, githubMark, jiraMark, prGlyph, slackMark,
} from "../ui/icons";
import { color, motion, part, radius, shadow, size, space, type } from "../ui/tokens.stylex";
import { ToggleButton } from "../ui/ToggleButton";
import { toolbar, ToolbarButton } from "../ui/Toolbar";
import { TreeRow } from "../ui/TreeRow";
import { ViewButton } from "../ui/ViewButton";
import { ViewDot } from "../ui/ViewDot";
import { CardRow } from "../ui/CardRow";
import { CountPill } from "../ui/CountPill";
import { FloatPill } from "../ui/FloatPill";
import { FoldButton } from "../ui/FoldButton";
import { LineButton } from "../ui/LineButton";
import { RailMark } from "../ui/RailMark";
import { ReplyField } from "../ui/ReplyField";
import { Mention } from "../ui/Mention";
import { Comment, CommentEdit, CommentSettled, CommentTools, CommentWhen, CommentWho, commentText, MoreButton, ResolveButton, ThreadCard, ThreadFoot } from "../ui/Thread";
import { Shimmer } from "../ui/Shimmer";
import { StripPart } from "../ui/StripPart";
import { WorkDot } from "../ui/WorkDot";
import { WorkRing } from "../ui/WorkRing";

const MENU: MenuItem[] = [
  { group: 0, heading: "Status", icon: <StateIcon state="backlog" />, label: "Backlog", hint: 1, current: true },
  { group: 0, icon: <StateIcon state="running" />, label: "Running", hint: 2 },
  { group: 1, icon: GLYPH.pencil, label: "Rename", hint: "R" },
  { group: 1, icon: GLYPH.pin, label: "Move to", more: true },
  { group: 2, label: "Show sub-issues", toggle: () => {}, checked: true },
  { group: 2, label: "Show empty groups", toggle: () => {} },
  { group: 3, label: "desk", sub: "~/projects/desk" },
];

const COMMANDS: MenuItem[] = [
  { group: 0, heading: "Navigation", icon: GLYPH.keys, label: "Go to inbox", keys: ["G", "I"] },
  { group: 0, icon: GLYPH.sliders, label: "Open settings", keys: ["Ctrl", ","] },
  { group: 1, heading: "Issues", icon: GLYPH.plus, label: "Create issue", keys: ["C"] },
];

const names = (group: object) => Object.keys(group).filter((k) => k.startsWith("--"));
const valueOf = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

export const DesignPage = observer(function DesignPage() {
  const theme = `${look.palette} ${look.theme}`;
  return (
    <>
      <Bar crumb={<BarTitle>Design</BarTitle>} tools={<span {...stylex.props(s.meta)}>{theme}</span>} />
      <Scroll>
        <div {...stylex.props(s.page)} key={theme}>
          <Section title="Colours">
            <div {...stylex.props(s.grid)}>
              {names(color).map((n) => (
                <Token key={n} name={n}><span {...stylex.props(s.swatch, dyn.fill(`var(${n})`))} /></Token>
              ))}
            </div>
          </Section>
          <Section title="Shadows">
            <div {...stylex.props(s.row)}>
              {names(shadow).map((n) => (
                <Token key={n} name={n}><span {...stylex.props(s.card, dyn.shadow(`var(${n})`))} /></Token>
              ))}
            </div>
          </Section>
          <Section title="Type">
            {names(type).filter((n) => n.startsWith("--font-size")).map((n) => (
              <Token key={n} name={n}><span {...stylex.props(s.sample, dyn.fontSize(`var(${n})`))}>Ship the composer's model chip</span></Token>
            ))}
            {names(type).filter((n) => n.startsWith("--weight")).map((n) => (
              <Token key={n} name={n}><span {...stylex.props(s.sample, dyn.weight(`var(${n})`))}>Ship the composer's model chip</span></Token>
            ))}
            {["--font", "--font-title", "--mono"].map((n) => (
              <Token key={n} name={n}><span {...stylex.props(s.sample, dyn.family(`var(${n})`))}>Ship the composer's model chip</span></Token>
            ))}
          </Section>
          <Section title="Corners">
            <div {...stylex.props(s.row)}>
              {names(radius).map((n) => (
                <Token key={n} name={n}><span {...stylex.props(s.box, dyn.radius(`var(${n})`))} /></Token>
              ))}
            </div>
          </Section>
          <Section title="Sizes and space">
            {[...names(size), ...names(space)].map((n) => (
              <Token key={n} name={n}><span {...stylex.props(s.bar, dyn.width(`var(${n})`))} /></Token>
            ))}
          </Section>
          <Section title="Motion">
            {names(motion).map((n) => <Token key={n} name={n} />)}
          </Section>
          <Section title="Parts">
            {names(part).map((n) => <Token key={n} name={n} />)}
          </Section>
          <Section title="Icons">
            <div {...stylex.props(s.grid)}>
              {Object.entries(GLYPH).map(([n, g]) => <Asset key={n} name={`GLYPH.${n}`}>{g}</Asset>)}
              {Object.entries({ TICK, CHEVRON, TRIANGLE, PLUS, MORE_ICON, BELL, BELL_OFF, INBOX_ICON, ISSUES_ICON, CHATS_ICON, EXTENSIONS_ICON })
                .map(([n, g]) => <Asset key={n} name={n}>{g}</Asset>)}
              <Asset name="slackMark(16)">{slackMark(16)}</Asset>
              <Asset name="jiraMark(16)">{jiraMark(16)}</Asset>
              <Asset name="githubMark(16)">{githubMark(16)}</Asset>
            </div>
          </Section>
          <Section title="Marks">
            <div {...stylex.props(s.grid)}>
              {STATES.map((st) => <Asset key={st} name={`StateIcon ${st}`}><StateIcon state={st} /></Asset>)}
              {PRIORITIES.map((p) => <Asset key={p} name={`PrioIcon ${p}`}><PrioIcon level={p} /></Asset>)}
              {["open", "draft", "merged", "closed"].map((st) => <Asset key={st} name={`prGlyph ${st}`}>{prGlyph(st)}</Asset>)}
              <Asset name="Ring"><Ring /></Asset>
            </div>
          </Section>
          <Section title="Button">
            {(["default", "primary", "ghost"] as const).map((v) => (
              <div key={v} {...stylex.props(s.row)}>
                <span {...stylex.props(s.label)}>{v}</span>
                {(["sm", "md", "lg"] as const).map((z) => <Button key={z} type="button" variant={v} size={z}>Size {z}</Button>)}
                <Button type="button" variant={v} icon={GLYPH.plus}>With icon</Button>
                <Button type="button" variant={v} disabled>Disabled</Button>
              </div>
            ))}
          </Section>
          <Section title="IconButton">
            {([false, true] as const).map((round) => (
              <div key={String(round)} {...stylex.props(s.row)}>
                <span {...stylex.props(s.label)}>{round ? "round" : "square"}</span>
                {(["xs", "sm", "md"] as const).map((z) => <IconButton key={z} type="button" size={z} round={round} label={`Size ${z}`} icon={GLYPH.pencil} />)}
                <IconButton type="button" round={round} on label="On" icon={GLYPH.pin} />
                <IconButton type="button" round={round} disabled label="Disabled" icon={GLYPH.trash} />
              </div>
            ))}
          </Section>
          <Section title="Tick">
            <div {...stylex.props(s.row)}>
              <Asset name="Tick"><TodoTick label="Mark as done" /></Asset>
              <Asset name="Tick on"><TodoTick label="Mark as not done" on /></Asset>
            </div>
          </Section>
          <Section title="AgentMark">
            <div {...stylex.props(s.row)}>
              <Asset name="AgentMark"><AgentMark name="keeper" /></Asset>
            </div>
          </Section>
          <Section title="CodeBlock">
            <div {...stylex.props(s.row)}>
              <span {...stylex.props(s.label)}>a message's</span>
              <CodeBlock code={"pnpm --filter web check\ngit log --oneline -3"} />
            </div>
          </Section>
          <Section title="Toggle">
            <div {...stylex.props(s.row)}>
              <span {...stylex.props(s.label)}>two icons</span>
              <ToggleDemo />
            </div>
          </Section>
          <Section title="RingButton">
            <div {...stylex.props(s.row)}>
              <RingButton type="button" label="Copy issue URL" icon={GLYPH.link} />
              <RingButton type="button" label="Copy issue ID" icon={GLYPH.id} />
              <RingButton type="button" disabled label="Disabled" icon={GLYPH.chat} />
            </div>
          </Section>
          <Section title="Prop">
            <div {...stylex.props(s.props)}>
              <PropButton title="PropButton"><StateIcon state="running" /><span>In Progress</span></PropButton>
              <PropButton tall title="PropButton tall"><LabelChip hue={1}>project:desk</LabelChip><LabelChip hue={4}>kind:design</LabelChip></PropButton>
              <PropText>PropText</PropText>
              <PropText wrap>PropText wrap: ~/projects/desk/.claude/worktrees/where-the-work-landed/and-on-and-on</PropText>
            </div>
          </Section>
          <Section title="FoldToggle and Checkbox">
            <div {...stylex.props(s.row)}>
              <span {...stylex.props(s.fold, foldHead.head, stylex.defaultMarker())}><FoldToggle />A section</span>
              <Checkbox defaultChecked aria-label="Checked" />
              <Checkbox aria-label="Unchecked" />
            </div>
          </Section>
          <Section title="Title">
            <Title title="An issue's title, editable where it is" save={() => {}} />
          </Section>
          <Section title="LiveDot">
            <div {...stylex.props(s.row)}>
              {(["", "idle", "working", "asks", "replied", "closed"] as const).map((st) => <Asset key={st} name={st || "none"}><LiveDot state={st} /></Asset>)}
            </div>
            <div {...stylex.props(s.row)}>
              <Asset name="SessionDots 1"><SessionDots dots={[{ key: "a", state: "working", hang: 0.6 }]} /></Asset>
              <Asset name="SessionDots 3"><SessionDots dots={[{ key: "a", state: "asks", hang: 0 }, { key: "b", state: "replied", hang: 1 }, { key: "c", state: "working", hang: 0 }]} /></Asset>
            </div>
          </Section>
          <Section title="Chips">
            <div {...stylex.props(s.row)}>
              {HUES.map((h) => <Asset key={h} name={`LabelChip ${h}`}><LabelChip hue={h}>{`hue:${h}`}</LabelChip></Asset>)}
            </div>
            <div {...stylex.props(s.row)}>
              {HUES.map((h) => <Asset key={h} name={`LabelDot ${h}`}><LabelDot hue={h} /></Asset>)}
            </div>
            <div {...stylex.props(s.row)}>
              <Asset name="Pill"><Pill>3 open</Pill></Asset>
              {(["row", "chips", "prop"] as const).map((at) => <Asset key={at} name={`DueChip ${at}`}><DueChip due={dayAfter(30)} closed={false} at={at} /></Asset>)}
              <Asset name="DueChip soon"><DueChip due={dayAfter(3)} closed={false} at="row" /></Asset>
              <Asset name="DueChip late"><DueChip due={dayAfter(-1)} closed={false} at="row" /></Asset>
            </div>
            <div {...stylex.props(s.row)}>
              {(["plain", "filled", "quiet"] as const).map((look) => <Asset key={look} name={`FieldChip ${look}`}><FieldChip look={look}><StateIcon state="running" /><span>In Progress</span></FieldChip></Asset>)}
              <Asset name="FieldChip unset"><FieldChip unset>{GLYPH.label}<span>Labels</span></FieldChip></Asset>
            </div>
          </Section>
          <Section title="Row">
            <GroupHead value="open" folded={false} toggle={() => {}} icon={<StateIcon state="running" />} label="In Progress" count={3} add={() => {}} />
            <TreeList>
              {ROWS.map(([name, look]) => (
                <li key={name}>
                  <Row to="/design" inTree {...look}>
                    <RowIcon dim={look.context}><PrioIcon level="high" /></RowIcon><RowIcon dim={look.context}><StateIcon state="running" /></RowIcon>
                    <RowTitle>{name}</RowTitle><Spacer /><RowDate dim={look.context}>Dec 13</RowDate>
                  </Row>
                </li>
              ))}
            </TreeList>
            <GroupHead value="folded" folded toggle={() => {}} icon={<StateIcon state="backlog" />} label="Backlog" count={12} />
            <div {...stylex.props(s.row)}>
              <Asset name="card"><Row to="/design" card><RowTitle>A card</RowTitle><RowDate>Dec 13</RowDate></Row></Asset>
              <Asset name="card focus"><Row to="/design" card focus><RowTitle>A card</RowTitle><RowDate>Dec 13</RowDate></Row></Asset>
              <Asset name="card selected"><Row to="/design" card selected><RowTitle>A card</RowTitle><RowDate>Dec 13</RowDate></Row></Asset>
            </div>
          </Section>
          <Section title="Notice">
            <div {...stylex.props(s.notices)}>
              <Notice to="/design"><NoticeMark kind="status"><StateIcon state="waiting" size={32} /></NoticeMark><NoticeLines title="Unread, an issue" says="Session replied" age="4m" /></Notice>
              <Notice to="/design" read focus><NoticeMark kind="agent" label="secretary">S</NoticeMark><NoticeLines read title="Read, focused, an agent" from="with lead" says="secretary wrote to you" age="2h" /></Notice>
              <Notice to="/design" read selected><NoticeMark label="Chat">{GLYPH.chat}</NoticeMark><NoticeLines read title="Selected, a chat" says="Chat replied" age="1d" /></Notice>
            </div>
          </Section>
          <Section title="Switch">
            <div {...stylex.props(s.row)}>
              <Asset name="off"><SwitchDemo /></Asset>
              <Asset name="on"><SwitchDemo on /></Asset>
              <Asset name="small"><SwitchDemo small /></Asset>
              <Asset name="small on"><SwitchDemo small on /></Asset>
              <Asset name="SwitchLabel"><SwitchDemo small label="Create more" /></Asset>
            </div>
          </Section>
          <Section title="TextField">
            <div {...stylex.props(s.row)}>
              <Asset name="empty"><TextField placeholder="Search extensions and MCP servers" aria-label="Empty field" /></Asset>
              <Asset name="filled"><TextField defaultValue="drawio" aria-label="Filled field" /></Asset>
            </div>
          </Section>
          <Section title="ViewButton">
            <div {...stylex.props(s.row)}>
              <Asset name="ViewButton"><ViewButton hook="design-view" title="New chat" onClick={() => {}}>{GLYPH.plus}</ViewButton></Asset>
              <Asset name="ViewDot"><ViewButton hook="design-view" title="Display options" onClick={() => {}}>{GLYPH.pencil}<ViewDot /></ViewButton></Asset>
              <Asset name="ViewDot inline"><span>Jump to latest<ViewDot inline /></span></Asset>
            </div>
          </Section>
          <Section title="Chat parts">
            <div {...stylex.props(s.row)}>
              <FloatPill aria-label="Your messages" icon={GLYPH.messages} />
              <span {...stylex.props(s.row, s.rail)}>
                <RailMark label="Read" state="read" />
                <RailMark label="Being read" state="on" />
                <RailMark label="Ahead" state="ahead" />
              </span>
              <Asset name="WorkDot"><WorkDot working /></Asset>
              <Asset name="idle"><WorkDot working={false} /></Asset>
              <Asset name="WorkRing"><span {...stylex.props(s.ringed)}><WorkRing /></span></Asset>
              <Shimmer>Reading tokens.stylex.ts</Shimmer>
            </div>
            <div {...stylex.props(s.row)}>
              <StripPart wide>3/5 tasks</StripPart>
              <StripPart after on>2 working</StripPart>
              <StripPart after>1 running</StripPart>
              <FoldButton open={false} caret={CARET}>2 earlier messages</FoldButton>
              <FoldButton open caret={CARET}>Fold the earlier messages</FoldButton>
            </div>
            <div {...stylex.props(s.row)}>
              <CountPill count={2}>Submit review</CountPill>
              <ReplyShown />
            </div>
            <div {...stylex.props(s.row)}>
              <LineButton icon={GLYPH.check} quote="The words of the thread's first comment">Resolved by Claude, fixed in 3f2a91c</LineButton>
            </div>
            <div {...stylex.props(s.row, s.cardBox)}>
              <CardRow>Overall words of a review</CardRow>
              <CardRow divided onClick={() => {}}>A comment on its lines, a row that opens its thread</CardRow>
            </div>
          </Section>
          <Section title="Thread">
            <div {...stylex.props(chat.column)}>
              <ThreadShown />
            </div>
          </Section>
          <Section title="Bar">
            <Bar crumb={<BarTitle>Issues</BarTitle>} tools={<IconButton type="button" round label="Display options" icon={GLYPH.pencil} />} />
            <Bar crumb={<BarTitle page>Settings</BarTitle>} />
            <Bar crumb={<><BarLink crumb to="/design">Issues</BarLink><BarSep /><BarCrumb>An issue's title</BarCrumb></>} tools={<BarMore title="Actions">{MORE_ICON}</BarMore>} />
          </Section>
          <Section title="Side">
            <div {...stylex.props(s.row, s.top)}>
              <div {...stylex.props(s.column)}>
                <NavLabel>Personal</NavLabel>
                <NavItem to="/design" icon={GLYPH.sliders}><NavTitle>NavItem</NavTitle></NavItem>
                <NavItem to="/design" here icon={GLYPH.parent}><NavTitle>NavItem here</NavTitle></NavItem>
              </div>
              <div {...stylex.props(s.sideRail)}>
                <NavItem rail here to="/design" aria-label="Inbox" icon={<RailIcon which="inbox" />}><NavCount>3</NavCount></NavItem>
                <NavItem rail to="/design" aria-label="Issues" icon={<RailIcon which="issues" />} />
              </div>
            </div>
          </Section>
          <Section title="StatusItem">
            <div {...stylex.props(s.row)}>
              <Asset name="StatusItem"><StatusItem><StatusName>Pool</StatusName><StatusText>5.2 GB</StatusText></StatusItem></Asset>
              <Asset name="StatusItem with a command"><StatusItem onClick={() => {}}><StatusName>Seat</StatusName><StatusText><StatusWord>Week</StatusWord>54%</StatusText></StatusItem></Asset>
              <Asset name="StatusText warning"><StatusItem><StatusText tone="warning">waiting</StatusText></StatusItem></Asset>
              <Asset name="StatusText danger"><StatusItem><StatusText tone="danger">brake</StatusText></StatusItem></Asset>
            </div>
          </Section>
          <Section title="Setting">
            <div {...stylex.props(s.setting)}>
              <SettingCard>
                <SettingRow id="design-pick" title="SettingPick" about="A menu of choices"><SettingPick id="design-pick" menu>System</SettingPick></SettingRow>
                <SettingRow id="design-input" title="SettingInput" about="Saved when it loses focus"><SettingInput id="design-input" defaultValue="drawio" /></SettingRow>
                <SettingRow id="design-switch" title="Switch" about="On or off"><SwitchDemo on /></SettingRow>
              </SettingCard>
              <ul {...stylex.props(s.flat)}>
                <SettingRow flat id="design-short" title="SettingRow flat" about="A row in an extension's settings"><SettingInput id="design-short" short defaultValue="300" /></SettingRow>
                <SettingRow flat id="design-run" title="SettingPick" about="A command"><SettingPick id="design-run">Run</SettingPick></SettingRow>
              </ul>
            </div>
          </Section>
          <Section title="FilterChip">
            <div {...stylex.props(s.row)}>
              <Asset name="FilterChip"><FilterChip label="Status" op="is" opTitle="Change to is not" onOp={() => {}} icons={<StateIcon state="running" />} values="In Progress" valuesTitle="Change the values" onValues={() => {}} onRemove={() => {}} /></Asset>
              <Asset name="search"><FilterChip search label="state" op="is" opTitle="Change to is not" onOp={() => {}} values="working" valuesTitle="Edit as text" onValues={() => {}} onRemove={() => {}} /></Asset>
              <Asset name="search foreign"><FilterChip search foreign label="state" op="is" opTitle="Change to is not" onOp={() => {}} values="working" valuesTitle="Edit as text" onValues={() => {}} onRemove={() => {}} /></Asset>
            </div>
          </Section>
          <Section title="BarButton">
            <div {...stylex.props(s.row)}>
              <Asset name="default"><BarButton>Clear</BarButton></Asset>
              <Asset name="strong"><BarButton tone="strong">Reset</BarButton></Asset>
              <Asset name="strong sm"><BarButton tone="strong" text="sm">Clear filters</BarButton></Asset>
              <Asset name="round"><BarButton round aria-label="Add filter">{PLUS}</BarButton></Asset>
              <Asset name="round dim"><BarButton round tone="dim" aria-label="Reverse the order">{PLUS}</BarButton></Asset>
            </div>
          </Section>
          <Section title="SelectButton and Segment">
            <div {...stylex.props(s.row)}>
              <Asset name="SelectButton"><SelectButton>Status</SelectButton></Asset>
              <Asset name="Segment"><Segment on={false}>List</Segment></Asset>
              <Asset name="Segment on"><Segment on>Board</Segment></Asset>
            </div>
          </Section>
          <Section title="Fields">
            <div {...stylex.props(s.row)}>
              <Asset name="PanelSearch"><PanelSearch placeholder="Search shortcuts" aria-label="Panel search" /></Asset>
              <Asset name="CommandInput"><CommandInput placeholder="Type a command or search…" aria-label="Command input" /></Asset>
            </div>
          </Section>
          <Section title="Menu">
            <div {...stylex.props(s.row, s.top)}>
              <MenuBox xstyle={s.still}><MenuList><MenuItems items={MENU} at={1} /></MenuList></MenuBox>
              <MenuBox xstyle={s.still}><MenuList><MenuItems items={[]} at={0} /></MenuList></MenuBox>
            </div>
            <MenuBox command xstyle={[s.still, s.wide]}>
              <MenuList><MenuItems items={COMMANDS} at={0} /></MenuList>
              <MenuFoot><MenuFootButton><kbd {...menuFootKbd()}>↵</kbd>Open</MenuFootButton></MenuFoot>
            </MenuBox>
          </Section>
          <Section title="Tooltip">
            <div {...stylex.props(s.row)}>
              <TipSample title="Filter  F" />
              <TipSample title="Go to inbox  G then I" />
              <TipSample title={"Chat  1\nChanges  2\nIssue  3"} />
              <TipSample title="" group raised />
            </div>
          </Section>
          <Section title="Toast">
            <div {...stylex.props(s.row)}>
              <Toast text="Moved to Done" xstyle={s.still} />
              <Toast text="Issue deleted" action={{ label: "Undo", kbd: "Ctrl Z", run: () => {} }} xstyle={s.still} />
            </div>
          </Section>
          <Section title="Date picker">
            <div {...stylex.props(s.row, s.top)}>
              <MenuBox className="date-pick" xstyle={s.still}>
                <DatePick focus={false} o={{ title: "Due date", current: dayText(new Date()), kinds: ["day"], set: () => {} }} />
              </MenuBox>
              <MenuBox className="date-pick" xstyle={s.still}>
                <DatePick focus={false} o={{ title: "Target date", current: `${new Date().getFullYear() + 1}-Q2`, set: () => {} }} />
              </MenuBox>
            </div>
          </Section>
          <Section title="BarPill">
            <div {...stylex.props(s.row)}>
              <BarPill title="Files" icon={GLYPH.files} count={10}>Files</BarPill>
              <BarPill title="Files" icon={GLYPH.files} count={10} on>Files</BarPill>
              <BarPill title="Pick a step" icon={GLYPH.commit} count={8}>All steps</BarPill>
              <BarPill round title="Previous step" icon={GLYPH.up} />
              <BarPill round title="Next step" icon={GLYPH.down} />
            </div>
          </Section>
          <Section title="TreeRow">
            <div {...stylex.props(s.tree)}>
              <TreeRow title="src">{GLYPH.folder}src</TreeRow>
              <TreeRow on title="App.tsx">{GLYPH.file}App.tsx</TreeRow>
              <TreeRow nested title="main.tsx">{GLYPH.file}main.tsx, nested</TreeRow>
            </div>
          </Section>
          <Section title="FilterField">
            <div {...stylex.props(s.tree)}>
              <FilterField icon={GLYPH.search} placeholder="Filter files…" aria-label="Filter files" />
            </div>
          </Section>
          <Section title="CheckChip">
            <div {...stylex.props(s.row)}>
              <Tick label="Reviewed" />
              <Tick on label="Reviewed" />
            </div>
          </Section>
          <Section title="BareButton">
            <div {...stylex.props(s.row)}>
              <BareButton>{GLYPH.file}A button that takes its parent's font and colour</BareButton>
            </div>
          </Section>
          <Section title="ToggleButton">
            <div {...stylex.props(s.row)}>
              <Flip label="Read mode" />
              <Flip on label="Read mode" />
            </div>
          </Section>
          <Section title="ToolbarButton">
            <div {...stylex.props(s.row)}>
              <span {...stylex.props(toolbar.box, s.still)}>
                <ToolbarButton title="Bold" aria-label="Bold"><b>B</b></ToolbarButton>
                <ToolbarButton on title="Italic" aria-label="Italic"><i>I</i></ToolbarButton>
                <ToolbarButton title="Strikethrough" aria-label="Strikethrough"><s>S</s></ToolbarButton>
              </span>
            </div>
          </Section>
          <Section title="LinkField and LinkBarButton">
            <div {...stylex.props(s.row)}>
              <span {...stylex.props(linkBar.box, s.still)}>
                <LinkField defaultValue="https://linear.app" aria-label="Link address" />
                <LinkBarButton title="Open link">{GLYPH.parent}</LinkBarButton>
                <LinkBarButton title="Remove link">{GLYPH.trash}</LinkBarButton>
              </span>
            </div>
          </Section>
          <Section title="ShowLinesButton">
            <div {...stylex.props(s.row)}>
              <span {...stylex.props(s.lines)}><ShowLinesButton title="Show 20 more lines down">{GLYPH.openDown}</ShowLinesButton></span>
              <span {...stylex.props(s.lines)}><ShowLinesButton title="Show 20 more lines up">{GLYPH.openUp}</ShowLinesButton></span>
              <span {...stylex.props(s.lines)}><ShowLinesButton title="Show the 12 unchanged lines">{GLYPH.openAll}</ShowLinesButton></span>
            </div>
          </Section>
          <Section title="Fold">
            <div {...stylex.props(chat.column)}>
              <FoldHead open={false}>Ran 3 commands</FoldHead>
              <FoldHead open>Ran 3 commands</FoldHead>
              <FoldHead open={false} wide>Context</FoldHead>
              <StepLine><StepName>Read</StepName><StepWhat>apps/web/src/ui/Fold.tsx</StepWhat></StepLine>
              <StepState error><StepLine><StepName>Bash</StepName><StepWhat>pnpm test</StepWhat></StepLine></StepState>
              <StepBusy><StepName>Edit</StepName><StepWhat>sessions/Dock.tsx</StepWhat></StepBusy>
              <StepLine><StepName peek>Grep</StepName><StepWhat>a step inside an agent</StepWhat></StepLine>
            </div>
          </Section>
          <Section title="QuietButton">
            <div {...stylex.props(s.row)}>
              <QuietButton kind="more">Show more</QuietButton>
              <QuietButton kind="line">Show 12 more lines</QuietButton>
              <QuietButton kind="step">3 more steps</QuietButton>
              <QuietButton kind="bare"><span>bare</span></QuietButton>
              <QuietButton kind="head">Stop teammate</QuietButton>
            </div>
          </Section>
          <Section title="Composer">
            <div {...stylex.props(chat.column, chat.composer)}>
              <ComposerFrame inline>
                <PickList>
                  <PickHead>Issues</PickHead>
                  <PickRow on issue><StateIcon state="running" /><PickId>DESK-1</PickId><PickTitle>An issue's title</PickTitle></PickRow>
                  <PickHead>Commands</PickHead>
                  <PickRow on={false}><PickLabel><bdi dir="ltr">/compact</bdi></PickLabel><PickHint>Clear the conversation but keep a summary</PickHint></PickRow>
                  <PickRow on={false}><PickLabel only><bdi dir="ltr">apps/web/src/ui/Picks.tsx</bdi></PickLabel></PickRow>
                </PickList>
                <ComposerText><textarea rows={1} placeholder="Reply…" aria-label="Reply" {...stylex.props(composerArea.area)} /></ComposerText>
                <ComposerFoot>
                  <FileButton title="Attach a file" onFiles={() => {}}>{GLYPH.plus}</FileButton>
                  <FootChip kind="shrinks">{GLYPH.folder}<span>~/projects/desk</span></FootChip>
                  <ComposerSpacer />
                  <FootChip kind="model">Opus 5.5</FootChip>
                  <FootChip kind="model" open>Opus 5.5</FootChip>
                  <RoundButton kind="ghost" title="Voice mode" icon={GLYPH.mic} />
                  <RoundButton kind="stop" title="Stop" icon={<svg width="10" height="10" viewBox="0 0 10 10" fill="currentColor"><rect x="1" y="1" width="8" height="8" rx="1.5" /></svg>} />
                  <RoundButton kind="send" title="Send" icon={GLYPH.send} />
                </ComposerFoot>
              </ComposerFrame>
            </div>
            <div {...stylex.props(s.row)}>
              <FootChip raised>en</FootChip>
              <Thumb name="notes.txt" kind="TXT" reading={false} fileIcon={GLYPH.file} removeIcon={GLYPH.close} onRemove={() => {}} />
              <Thumb name="reading.txt" kind="TXT" reading fileIcon={GLYPH.file} removeIcon={GLYPH.close} onRemove={() => {}} />
            </div>
          </Section>
          <Section title="Ask">
            <div {...stylex.props(chat.column, chat.ask)}>
              <AskOption on label="Keep both" description="The two stay side by side" onClick={() => {}} />
              <AskOption on={false} label="Drop the old one" onClick={() => {}} />
              <AskOther placeholder="Something else…" aria-label="Something else" />
            </div>
          </Section>
          <Section title="Chat head and foot">
            <div {...stylex.props(s.row)}>
              <HeadTab on icon={GLYPH.chat} title="Chat" />
              <HeadTab on={false} icon={GLYPH.changes} title="Changes" />
              <ChatPill dot={<LiveDot state="working" title="Working" />} title="A chat you left" closeIcon={GLYPH.close} onOpen={() => {}} onDismiss={() => {}} />
            </div>
            <div {...stylex.props(chat.foot)}>
              <FootPill>Jump to latest</FootPill>
            </div>
          </Section>
          <Section title="RunRow">
            <div {...stylex.props(chat.column)}>
              <RunRow><span>Explore</span><span>Searching the chat's styles</span></RunRow>
              <RunRow title="Open its chat" onClick={() => {}}><span>reviewer</span><span>Reading the diff</span></RunRow>
            </div>
          </Section>
        </div>
      </Scroll>
    </>
  );
});

function ThreadShown() {
  const [text, setText] = useState("");
  const [edit, setEdit] = useState("Keep the column's name, please");
  return (
    <ThreadCard white>
      <Comment by="you">
        <CommentWho>You<CommentWhen>12:34 Edited</CommentWhen><CommentTools><MoreButton onClick={() => {}} /><ResolveButton resolved={false} onClick={() => {}} /></CommentTools></CommentWho>
        <div {...stylex.props(commentText.text)}><Mention>@claude</Mention> keep the column's name</div>
      </Comment>
      <Comment by="claude" divided>
        <CommentWho>Claude<CommentWhen>12:35</CommentWhen><CommentSettled>Resolved</CommentSettled></CommentWho>
        <div {...stylex.props(commentText.text)}>The Jira column keeps its name.</div>
      </Comment>
      <Comment by="you" divided>
        <CommentWho>You<CommentWhen>12:36</CommentWhen></CommentWho>
        <CommentEdit value={edit} onChange={setEdit} onSave={() => {}} onCancel={() => {}} />
      </Comment>
      <ThreadFoot value={text} onChange={setText} onSend={() => setText("")} />
    </ThreadCard>
  );
}

function ReplyShown() {
  const [text, setText] = useState("");
  return <ReplyField value={text} onChange={setText} onSend={() => setText("")} />;
}

function ToggleDemo() {
  const [mode, setMode] = useState<"code" | "chat">("code");
  return <Toggle options={[{ value: "code", label: "Code", icon: GLYPH.code }, { value: "chat", label: "Chat", icon: GLYPH.chatLine }]} value={mode} onChange={setMode} />;
}

const HUES: Hue[] = [0, 1, 2, 3, 4, 5, 6, 7];

const CARET = <svg width="10" height="10" viewBox="0 0 10 10" fill="currentColor"><path d="M3 1.5l4 3.5-4 3.5z" /></svg>;

const ROWS: [string, { focus?: boolean; selected?: boolean; context?: boolean; nested?: boolean; sub?: boolean }][] = [
  ["Row", {}], ["focus", { focus: true }], ["selected", { selected: true }], ["context", { context: true }], ["nested", { nested: true }], ["sub", { sub: true }],
];

function dayAfter(days: number) {
  const d = new Date(Date.now() + days * 86_400_000);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function SwitchDemo({ on: start = false, small, label }: { on?: boolean; small?: boolean; label?: string }) {
  const [on, set] = useState(start);
  const box = <Switch small={small} on={on} change={set} aria-label={label ?? "Switch"} />;
  return label ? <SwitchLabel>{box}{label}</SwitchLabel> : box;
}

function Flip({ on: start = false, label }: { on?: boolean; label: string }) {
  const [on, set] = useState(start);
  return <ToggleButton on={on} onClick={() => set(!on)}>{label}</ToggleButton>;
}

function Tick({ on: start = false, label }: { on?: boolean; label: string }) {
  const [on, set] = useState(start);
  return <CheckChip on={on} change={set}>{label}</CheckChip>;
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section {...stylex.props(s.section)}>
      <h2 {...stylex.props(s.heading)}>{title}</h2>
      {children}
    </section>
  );
}

function Token({ name, children }: { name: string; children?: ReactNode }) {
  return (
    <div {...stylex.props(s.token)}>
      {children}
      <span {...stylex.props(s.name)}>{name}</span>
      <span {...stylex.props(s.value)} title={valueOf(name)}>{valueOf(name)}</span>
    </div>
  );
}

function TipSample({ title, group, raised }: { title: string; group?: boolean; raised?: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => { box.current?.replaceChildren(tipSample(title, { group, raised })); }, [title, group, raised]);
  return <div ref={box} />;
}

function Asset({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div {...stylex.props(s.token)}>
      <span {...stylex.props(s.icon)}>{children}</span>
      <span {...stylex.props(s.name)}>{name}</span>
    </div>
  );
}

const s = stylex.create({
  ringed: { position: "relative", display: "block", width: 20, height: 20, borderRadius: "50%", backgroundColor: color["--bg-active"] },
  page: { boxSizing: "border-box", maxWidth: size["--column"], marginInline: "auto", paddingBlock: `${space["--space-24"]} 120px`, paddingInline: space["--space-24"] },
  meta: { color: color["--text-3"], fontSize: type["--font-size-xs"] },
  section: { marginBottom: space["--space-24"] },
  heading: {
    margin: `0 0 ${space["--space-8"]}`, fontFamily: type["--font-title"], fontSize: type["--font-size-md"],
    fontWeight: type["--weight-medium"], color: color["--text-1"],
  },
  grid: { display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(220px, 1fr))", gap: `0 ${space["--space-16"]}` },
  row: { display: "flex", flexWrap: "wrap", alignItems: "center", gap: space["--space-8"], marginBottom: space["--space-8"] },
  notices: { display: "flex", flexDirection: "column", width: 400 },
  token: { display: "flex", alignItems: "center", gap: space["--space-8"], minWidth: 0, minHeight: size["--control-md"] },
  name: { flexShrink: 0, fontFamily: type["--mono"], fontSize: type["--font-size-xs"], color: color["--text-2"] },
  value: {
    minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap",
    fontFamily: type["--mono"], fontSize: type["--font-size-xs"], color: color["--text-4"],
  },
  sample: { flexShrink: 0, whiteSpace: "nowrap" },
  label: { width: 56, fontSize: type["--font-size-xs"], color: color["--text-3"] },
  swatch: {
    flexShrink: 0, width: size["--icon-md"], height: size["--icon-md"], borderRadius: radius["--radius-mark"],
    boxShadow: `0 0 0 1px ${color["--border-2"]}`,
  },
  card: { flexShrink: 0, width: 40, height: 28, borderRadius: radius["--radius-field"], backgroundColor: color["--bg-raised"] },
  box: { flexShrink: 0, width: 32, height: 32, backgroundColor: color["--bg-active"] },
  bar: { flexShrink: 0, height: 8, borderRadius: radius["--radius-mark"], backgroundColor: color["--accent"] },
  icon: { display: "inline-grid", placeItems: "center", minWidth: size["--icon-md"], minHeight: size["--icon-md"], color: color["--text-2"] },
  top: { alignItems: "flex-start" },
  column: { display: "flex", flexDirection: "column", gap: 1, width: 220 },
  sideRail: { display: "flex", flexDirection: "column", gap: space["--space-10"], paddingBlock: space["--space-12"], paddingInline: space["--space-12"] },
  still: { position: "relative", zIndex: "auto", left: "auto", right: "auto", top: "auto", bottom: "auto", transform: "none", flexShrink: 0 },
  wide: { width: "100%", maxWidth: "100%" },
  props: { width: 272, paddingInline: space["--space-8"] },
  fold: { marginLeft: space["--space-24"], fontSize: type["--font-size-xl"], fontWeight: type["--weight-semibold"], color: color["--text-1"] },
  rail: { flexDirection: "column", gap: 0, alignItems: "flex-end", "--pitch": "8px" },
  cardBox: {
    display: "block",
    width: 360,
    overflow: "hidden",
    borderWidth: "0.5px",
    borderStyle: "solid",
    borderColor: color["--border-2"],
    borderRadius: radius["--radius-card"],
    backgroundColor: color["--bg-raised"],
  },
  tree: { display: "flex", flexDirection: "column", gap: 1, width: 236, marginBottom: space["--space-8"], fontSize: type["--font-size-xs"] },
  lines: { display: "block", width: 48 },
  setting: { display: "flex", flexDirection: "column", gap: space["--space-16"], maxWidth: 640 },
  flat: { margin: 0, padding: 0, listStyle: "none" },
});

const dyn = stylex.create({
  fill: (v: string) => ({ backgroundColor: v }),
  shadow: (v: string) => ({ boxShadow: v }),
  fontSize: (v: string) => ({ fontSize: v, color: color["--text-1"] }),
  weight: (v: string) => ({ fontWeight: v, color: color["--text-1"] }),
  family: (v: string) => ({ fontFamily: v, color: color["--text-1"] }),
  radius: (v: string) => ({ borderRadius: v }),
  width: (v: string) => ({ width: v }),
});

const chat = stylex.create({
  ask: { alignItems: "stretch", gap: 6 },
  foot: { position: "relative", height: 1, marginTop: 48, marginBottom: space["--space-8"] },
  composer: { paddingTop: 170, alignItems: "stretch", maxWidth: 480 },
  column: { display: "flex", flexDirection: "column", alignItems: "flex-start", gap: space["--space-4"], maxWidth: 360, marginBottom: space["--space-8"] },
});
