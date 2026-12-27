// desk's icons (templates/macros.html and desk.js's GLYPH): Linear's shapes, coloured by desk.css's variables so they
// follow the theme. Each renders the same SVG the old pages drew.
import * as stylex from "@stylexjs/stylex";
import { cloneElement, type ReactElement, type ReactNode } from "react";
import { observer } from "mobx-react-lite";
import { extras } from "../frame/theme";
import type { Priority, State, Status } from "../lib/desk";
import { NOEL_RAIL, NoelStateIcon } from "./noelIcons";
import { cls } from "./sx";

const FILL: Record<string, number> = { backlog: 0, todo: 0, running: 0.5, review: 0.75, landing: 0.9 };

export const StateIcon = observer(function StateIcon({ state, size = 14, xstyle }: { state: Status | "todo"; size?: number; xstyle?: stylex.StyleXStyles }) {
  const className = xstyle ? cls(xstyle) : undefined;
  if (extras.icons === "noel") return <NoelStateIcon state={state === "review" ? "landing" : state === "todo" ? "backlog" : state} size={size} className={className} />;
  const svg = stateSvg(state, size);
  return className ? cloneElement(svg, { className }) : svg;
});

function stateSvg(state: Status | "todo", size: number): ReactElement<{ className?: string }> {
  if (state === "done")
    return (
      <svg width={size} height={size} viewBox="0 0 14 14" style={{ color: "var(--state-done)" }}>
        <circle cx="7" cy="7" r="6.25" fill="currentColor" />
        <path d="M4.4 7.1l1.8 1.8 3.4-3.6" fill="none" style={{ stroke: "var(--state-mark)" }} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  if (state === "dropped")
    return (
      <svg width={size} height={size} viewBox="0 0 14 14" style={{ color: "var(--state-dropped)" }}>
        <circle cx="7" cy="7" r="6.25" fill="currentColor" />
        <path d="M5 5l4 4M9 5l-4 4" style={{ stroke: "var(--state-cross)" }} strokeWidth="1.5" strokeLinecap="round" />
      </svg>
    );
  if (state === "waiting")
    return (
      <svg width={size} height={size} viewBox="0 0 14 14" fill="none" style={{ color: "var(--state-waiting)" }}>
        <circle cx="7" cy="7" r="6" stroke="currentColor" strokeWidth="1.5" />
        <path d="M5.6 4.9v4.2M8.4 4.9v4.2" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      </svg>
    );
  const f = FILL[state] ?? 0;
  return (
    <svg width={size} height={size} viewBox="0 0 14 14" fill="none" style={{ color: `var(--state-${state === "todo" ? "backlog" : state})` }}>
      <circle cx="7" cy="7" r="6" stroke="currentColor" strokeWidth="1.5" {...(state === "backlog" ? { strokeDasharray: "1.4 1.74", strokeDashoffset: "0.65" } : {})} />
      {f > 0 && <circle cx="7" cy="7" r="2" stroke="currentColor" strokeWidth="4" strokeDasharray={`${(12.566 * f).toFixed(3)} 12.566`} transform="rotate(-90 7 7)" />}
    </svg>
  );
}

export function PrioIcon({ level }: { level: Priority }) {
  if (level === "urgent")
    return (
      <svg width="16" height="16" viewBox="0 0 16 16" style={{ fill: "var(--urgent)" }}>
        <path d="M3 1C1.91 1 1 1.91 1 3v10c0 1.09.91 2 2 2h10c1.09 0 2-.91 2-2V3c0-1.09-.91-2-2-2H3zm4 3h2l-.25 5H7.25L7 4zm2 7a1 1 0 1 1-2 0 1 1 0 0 1 2 0z" />
        <path d="M7 4h2l-.25 5H7.25L7 4zm2 7a1 1 0 1 1-2 0 1 1 0 0 1 2 0z" style={{ fill: "var(--icon-cutout)" }} />
      </svg>
    );
  if (level === "none")
    return (
      <svg width="16" height="16" viewBox="0 0 16 16" style={{ fill: "var(--text-3)" }}>
        <rect x="1.5" y="7.25" width="3" height="1.5" rx=".5" />
        <rect x="6.5" y="7.25" width="3" height="1.5" rx=".5" />
        <rect x="11.5" y="7.25" width="3" height="1.5" rx=".5" />
      </svg>
    );
  const n = { high: 3, medium: 2, low: 1 }[level];
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" style={{ fill: "var(--prio)" }}>
      <rect x="1.5" y="8" width="3" height="6" rx="1" />
      <rect x="6.5" y="5" width="3" height="9" rx="1" {...(n < 2 ? { fillOpacity: ".4" } : {})} />
      <rect x="11.5" y="2" width="3" height="12" rx="1" {...(n < 3 ? { fillOpacity: ".4" } : {})} />
    </svg>
  );
}

// An open session that is idle: the status circle with nothing in it.
export function Ring({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 14 14" fill="none" style={{ color: "var(--state-backlog)" }}>
      <circle cx="7" cy="7" r="6" stroke="currentColor" strokeWidth="1.5" />
    </svg>
  );
}

export function fieldIcon(field: "state" | "priority", value: string): ReactNode {
  if (field === "state") return <StateIcon state={value as State} />;
  return <PrioIcon level={value as Priority} />;
}

// One of Linear's icons, drawn filled rather than stroked.
const filled = (path: ReactNode) => (
  <svg className="glyph" width="16" height="16" viewBox="0 0 16 16" fill="currentColor">{path}</svg>
);

const glyph = (path: ReactNode) => (
  <svg className="glyph" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round">{path}</svg>
);

const PROMPT = "M4.0267 6.46804L2.81349 8.48205C2.61801 8.80657 2.97218 9.18323 3.3081 9.00806L8.65275 6.22102C8.92108 6.08111 8.9217 5.69737 8.65383 5.55658L3.30555 2.7455C2.97024 2.56926 2.61486 2.94466 2.80918 3.26982L4.02872 5.31041C4.24186 5.66706 4.24108 6.11214 4.0267 6.46804Z";

export const GLYPH = {
  // Linear's own, from linear.app's icon sprite on 20 Oct: Calendar, the start and target date chips', Chat, and the
  // Link on an issue's Copy issue URL; the Branch on its Copy branch name, from OE-705 on 28 Oct; the Label on its
  // Filter menu's Labels row, on 15 Nov.
  link: filled(<path d="M9.30558 10.206C9.57224 10.4726 9.59447 10.8912 9.37225 11.1831L9.30558 11.2594L6.84751 13.7175C5.58692 14.9781 3.54311 14.9781 2.28252 13.7175C1.0654 12.5004 1.02344 10.5531 2.15661 9.28564L2.28252 9.15251L4.74059 6.69443C5.0315 6.40353 5.50315 6.40353 5.79405 6.69443C6.06071 6.9611 6.08294 7.37963 5.86072 7.67161L5.79405 7.74789L3.33598 10.206C2.6572 10.8847 2.6572 11.9853 3.33598 12.664C3.98082 13.3089 5.00628 13.3411 5.68918 12.7608L5.79405 12.664L8.25212 10.206C8.54303 9.91506 9.01468 9.91506 9.30558 10.206ZM9.82982 6.17019C10.1207 6.46109 10.1207 6.93274 9.82982 7.22365L7.34921 9.70427C7.0583 9.99518 6.58665 9.99518 6.29575 9.70427C6.00484 9.41337 6.00484 8.94172 6.29575 8.65081L8.77637 6.17019C9.06727 5.87928 9.53892 5.87928 9.82982 6.17019ZM13.7175 2.2825C14.9346 3.49962 14.9766 5.44688 13.8434 6.71436L13.7175 6.84749L11.2594 9.30557C10.9685 9.59647 10.4969 9.59647 10.206 9.30557C9.93931 9.03891 9.91709 8.62037 10.1393 8.32839L10.206 8.25211L12.664 5.79403C13.3428 5.11525 13.3428 4.01474 12.664 3.33596C12.0192 2.69112 10.9938 2.65888 10.3109 3.23923L10.206 3.33596L7.74791 5.79403C7.457 6.08494 6.98535 6.08494 6.69445 5.79403C6.42779 5.52737 6.40556 5.10883 6.62778 4.81686L6.69445 4.74057L9.15252 2.2825C10.4131 1.02191 12.4569 1.02191 13.7175 2.2825Z" />),
  label: filled(<><path d="M12 11.5V13H5.132v-1.5H12Zm1.5-1.5V6a1.5 1.5 0 0 0-1.346-1.492L12 4.5H5.133a.5.5 0 0 0-.303.103l-.08.076-2.382 2.834a.5.5 0 0 0-.11.234l-.008.087v.331a.5.5 0 0 0 .118.321l2.382 2.835a.5.5 0 0 0 .383.179V13l-.22-.012a2 2 0 0 1-1.16-.54l-.15-.16L1.218 9.45a2 2 0 0 1-.46-1.11L.75 8.165v-.331a2 2 0 0 1 .363-1.147l.106-.14 2.383-2.834a2 2 0 0 1 1.312-.701L5.134 3H12a3 3 0 0 1 3 3v4a3 3 0 0 1-3.002 3v-1.5c.778 0 1.417-.59 1.494-1.347L13.5 10Z" /><path d="M5.5 8a1 1 0 1 1 2 0 1 1 0 0 1-2 0Z" /></>),
  branch: filled(<><path fillRule="evenodd" clipRule="evenodd" d="M3.5 1C4.88043 1.00021 5.99974 2.11959 6 3.5C5.99983 4.61924 5.26408 5.56623 4.25 5.88477V14.251C4.24971 14.6649 3.91396 15.0009 3.5 15.001C3.08597 15.001 2.75029 14.6649 2.75 14.251V5.88477C1.73602 5.56608 1.00017 4.61906 1 3.5C1.00026 2.11962 2.11962 1.00026 3.5 1ZM3.5 2.48535C2.93987 2.48561 2.48561 2.93987 2.48535 3.5C2.48556 4.06017 2.93984 4.51439 3.5 4.51465C4.0602 4.51444 4.51444 4.0602 4.51465 3.5C4.51439 2.93984 4.06017 2.48556 3.5 2.48535Z" /><path fillRule="evenodd" clipRule="evenodd" d="M10 5C11.7949 5 13.25 6.45507 13.25 8.25V10.1143C14.2642 10.4328 14.9998 11.3807 15 12.5C14.9998 13.8805 13.8805 14.9998 12.5 15C11.1196 14.9997 10.0002 13.8804 10 12.5C10.0002 11.3809 10.7359 10.433 11.75 10.1143V8.25C11.75 7.2835 10.9665 6.5 10 6.5H8.25C7.83579 6.5 7.5 6.16421 7.5 5.75C7.5 5.33579 7.83579 5 8.25 5H10ZM12.5 11.5C12.4628 11.5 12.4264 11.4955 12.3906 11.4902C11.8819 11.545 11.4856 11.9768 11.4854 12.5C11.4856 13.0602 11.9398 13.5144 12.5 13.5146C13.0602 13.5144 13.5144 13.0602 13.5146 12.5C13.5144 11.9766 13.1184 11.5447 12.6094 11.4902C12.5736 11.4955 12.5372 11.5 12.5 11.5Z" /></>),
  chat: filled(<path fillRule="evenodd" clipRule="evenodd" d="M11.869 11.52c.946-.767 1.631-1.956 1.631-3.77s-.685-3.003-1.631-3.77C10.879 3.178 9.486 2.75 8 2.75c-1.694 0-3.065.44-3.985 1.213-.88.74-1.515 1.918-1.515 3.787 0 1.104.255 1.96.641 2.622.541.81.224 1.65.119 1.906-.073.177-.16.344-.219.455l-.03.057a7 7 0 0 0-.136.268c.242.18.563.217 1.1.078a7 7 0 0 0 .893-.32l.027-.01c.124-.052.29-.12.438-.17.08-.027.21-.067.36-.092.09-.014.365-.057.695.03A7.3 7.3 0 0 0 8 12.75c1.486 0 2.88-.428 3.869-1.23m-5.852 2.507A8.8 8.8 0 0 0 8 14.25c3.501 0 7-2.005 7-6.5s-3.499-6.5-7-6.5c-3.866 0-7 2.005-7 6.5 0 1.372.326 2.512.878 3.434.168.222.003.535-.19.901-.3.565-.665 1.257.02 1.942 1.215 1.215 2.864.534 3.739.173.289-.119.493-.203.57-.173" />),
  search: filled(<path fillRule="evenodd" d="M7 2C9.76142 2 12 4.23858 12 7C12 8.11012 11.6375 9.13519 11.0254 9.96484L13.7803 12.7197L13.832 12.7764C14.0723 13.0709 14.0549 13.5057 13.7803 13.7803C13.5057 14.0549 13.0709 14.0723 12.7764 13.832L12.7197 13.7803L9.96484 11.0254C9.13519 11.6375 8.11012 12 7 12C4.23858 12 2 9.76142 2 7C2 4.23858 4.23858 2 7 2ZM7 3.5C5.067 3.5 3.5 5.067 3.5 7C3.5 8.933 5.067 10.5 7 10.5C8.933 10.5 10.5 8.933 10.5 7C10.5 5.067 8.933 3.5 7 3.5Z" />), // the sidebar's Search
  calendar: filled(<path d="M11 1a4 4 0 0 1 4 4v6a4 4 0 0 1-4 4H5a4 4 0 0 1-4-4V5a4 4 0 0 1 4-4zm2.5 5h-11v5A2.5 2.5 0 0 0 5 13.5h6a2.5 2.5 0 0 0 2.5-2.5z" />),
  start: filled(<><path d="M11 1C13.2091 1 15 2.79086 15 5V6.25C15 6.66421 14.6642 7 14.25 7C13.8358 7 13.5 6.66421 13.5 6.25V6H2.5V11C2.5 12.3807 3.61929 13.5 5 13.5H6.25C6.66421 13.5 7 13.8358 7 14.25C7 14.6642 6.66421 15 6.25 15H5C2.79086 15 1 13.2091 1 11V5C1 2.79086 2.79086 1 5 1H11Z" /><path fillRule="evenodd" clipRule="evenodd" d="M10.9118 8.16689C11.0947 7.96599 11.4153 7.94327 11.6279 8.11614L14.8823 10.7625C14.8952 10.7731 14.9073 10.7846 14.9185 10.7968C15.0402 10.931 15.0237 11.133 14.8818 11.2479L11.6272 13.8845C11.5351 13.959 11.4179 14 11.2967 14C11.0162 14 10.7889 13.7851 10.7889 13.5201L10.7903 12.1013C8.78103 11.922 6 11.3681 6 11.0389C6 10.79 6.26274 10.4027 10.7882 9.87701L10.7889 8.4799C10.7889 8.36503 10.8325 8.25396 10.9118 8.16689Z" /></>),
  target: filled(<path fillRule="evenodd" clipRule="evenodd" d="M15 5C15 2.79086 13.2091 1 11 1H5C2.79086 1 1 2.79086 1 5V11C1 13.2091 2.79086 15 5 15H6.25C6.66421 15 7 14.6642 7 14.25C7 13.8358 6.66421 13.5 6.25 13.5H5C3.61929 13.5 2.5 12.3807 2.5 11V6H13.5V6.25C13.5 6.66421 13.8358 7 14.25 7C14.6642 7 15 6.66421 15 6.25V5ZM11.5001 8C11.9143 8 12.2501 8.33579 12.2501 8.75V10.75L14.2501 10.75C14.6643 10.75 15.0001 11.0858 15.0001 11.5C15.0001 11.9142 14.6643 12.25 14.2501 12.25L12.2501 12.25V14.25C12.2501 14.6642 11.9143 15 11.5001 15C11.0859 15 10.7501 14.6642 10.7501 14.25V12.25H8.75C8.33579 12.25 8 11.9142 8 11.5C8 11.0858 8.33579 10.75 8.75 10.75L10.7501 10.75V8.75C10.7501 8.33579 11.0859 8 11.5001 8Z" />),
  parent: glyph(<path d="M4.5 2.5v6a2 2 0 0 0 2 2h6M10 8l2.5 2.5L10 13" />),
  home: glyph(<path d="M2.5 7.25 8 2.5l5.5 4.75V13a.75.75 0 0 1-.75.75H10V10H6v3.75H3.25A.75.75 0 0 1 2.5 13z" />),
  plus: glyph(<path d="M8 3.5v9M3.5 8h9" />),
  id: filled(<>
    <path d="M10.957 1.8643C11.4444 2.31542 11.0188 3 10.3547 3c-.2436 0-.47136-.10549-.67781-.23466C9.40812 2.59719 9.09041 2.5 8.75 2.5h-4.5c-.47683 0-.90911.1907-1.22475.5H3v.02525c-.3093.31564-.5.74792-.5 1.22475v4.5c0 .34041.09719.65812.26534.92689C2.8945 9.88334 3 10.1111 3 10.3547c0 .6641-.68458 1.0897-1.1357.6023C1.32786 10.3775 1 9.60202 1 8.75v-4.5C1 2.45507 2.45507 1 4.25 1h4.5c.85202 0 1.6275.32786 2.207.8643ZM11.8284 8.34533c.3757.7514.406 1.62906.0829 2.40447l-.0815.1957c-.2018.4842-.6749.7996-1.1994.7996h-.1255V7.75506h.3685c.4044 0 .7742.22851.955.59027Z" />
    <path fillRule="evenodd" clipRule="evenodd" d="M11.7499 14.9999c1.795 0 3.25-1.455 3.25-3.25V7.24994c0-1.79492-1.455-3.25-3.25-3.25H7.24994c-1.79492 0-3.25 1.45508-3.25 3.25v4.49996c0 1.795 1.45508 3.25 3.25 3.25h4.49996ZM7.24995 6.24506c.41697 0 .755.33802.755.755v5.50004c0 .4169-.33803.755-.755.755-.41698 0-.755-.3381-.755-.755V7.00006c0-.41698.33802-.755.755-.755Zm6.05515 5.08554c.4919-1.1805.4459-2.51666-.1261-3.66056-.4366-.87332-1.3292-1.42498-2.3056-1.42498H9.74992c-.41697 0-.755.33802-.755.755v5.50004c0 .4169.33803.755.755.755h.88048c1.1341 0 2.157-.682 2.5932-1.7289l.0815-.1956Z" />
  </>),
  archive: glyph(<><rect x="2" y="3" width="12" height="3" rx="1" /><path d="M3 6v6.5c0 .28.22.5.5.5h9c.28 0 .5-.22.5-.5V6M6.5 8.75h3" /></>),
  trash: glyph(<path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 8.5h5.8l.6-8.5" />),
  pencil: glyph(<path d="M10.5 2.75l2.75 2.75L6 12.75H3.25V10zM9 4.25L11.75 7" />),
  none: glyph(<><circle cx="8" cy="8" r="5.5" /><path d="M4.2 11.8l7.6-7.6" /></>),
  mic: filled(<><path fillRule="evenodd" clipRule="evenodd" d="M8 1a3.5 3.5 0 0 1 3.5 3.5v2.25a3.5 3.5 0 0 1-7 0V4.5A3.5 3.5 0 0 1 8 1Zm0 1.5a2 2 0 0 0-2 2v2.25a2 2 0 0 0 4 0V4.5a2 2 0 0 0-2-2Z" /><path d="M3.5 6.75a.75.75 0 0 0-1.5 0 6 6 0 0 0 12 0 .75.75 0 0 0-1.5 0 4.5 4.5 0 0 1-9 0Z" /><path d="M7.25 12.5h1.5v1.75a.75.75 0 0 1-1.5 0V12.5Z" /></>),
  stop: filled(<rect x="4" y="4" width="8" height="8" rx="2" />),
  send: filled(<path d="M11.48 5.674a.75.75 0 1 1-.96 1.152L8.75 5.351v6.899a.75.75 0 0 1-1.5 0V5.351L5.48 6.826a.75.75 0 0 1-.96-1.152l3-2.5a.75.75 0 0 1 .96 0l3 2.5Z" />),
  folder: glyph(<path d="M2 4.5c0-.83.67-1.5 1.5-1.5h3l1.5 1.5h4.5c.83 0 1.5.67 1.5 1.5v5.5c0 .83-.67 1.5-1.5 1.5h-9C2.67 13 2 12.33 2 11.5v-7z" />),
  messages: glyph(<><path d="M6 4h7.5M6 8h7.5M6 12h7.5" /><path d="M2.75 4h.01M2.75 8h.01M2.75 12h.01" strokeWidth="1.8" /></>), // your messages in a chat, a list (ChatNav.tsx)
  diagram: glyph(<><rect x="1.75" y="2.25" width="5" height="4" rx="1" /><rect x="9.25" y="9.75" width="5" height="4" rx="1" /><path d="M4.25 6.25v5.5h5" /></>), // a step's diagram
  changes: glyph(<path d="M9 1.75H4.75a1.25 1.25 0 0 0-1.25 1.25v10c0 .69.56 1.25 1.25 1.25h6.5c.69 0 1.25-.56 1.25-1.25V5.25zM9 1.75v3.5h3.5M8 5.25v3M6.5 6.75h3M6.5 10.75h3" />), // a file with a + and a −: an issue's Changes
  files: glyph(<path d="M2.5 3.5h11M5 8h8.5M7.5 12.5h6" />), // Linear's Files pill in a diff: the file list
  commit: glyph(<><circle cx="8" cy="8" r="2.5" /><path d="M1.5 8h4M10.5 8h4" /></>), // a commit, as Linear's Commit filter draws one: a step's
  up: glyph(<path d="M4 10l4-4 4 4" />),
  down: glyph(<path d="M4 6l4 4 4-4" />),
  file: glyph(<><path d="M9 1.75H4.75a1.25 1.25 0 0 0-1.25 1.25v10c0 .69.56 1.25 1.25 1.25h6.5c.69 0 1.25-.56 1.25-1.25V5.25z" /><path d="M9 1.75v3.5h3.5" /></>),
  system: glyph(<><rect x="2" y="3" width="12" height="8.5" rx="1.5" /><path d="M6 14h4M8 11.5V14" /></>),
  light: glyph(<><circle cx="8" cy="8" r="2.75" /><path d="M8 1.75v1.5M8 12.75v1.5M1.75 8h1.5M12.75 8h1.5M3.6 3.6l1.05 1.05M11.35 11.35l1.05 1.05M3.6 12.4l1.05-1.05M11.35 4.65l1.05-1.05" /></>),
  dark: glyph(<path d="M13 9.6A5.5 5.5 0 0 1 6.4 3a5.5 5.5 0 1 0 6.6 6.6z" />),
  sliders: glyph(<path d="M2.5 4.5h3M9.5 4.5h4M2.5 11.5h6M12.5 11.5h1M7.5 3v3M10.5 10v3" />),
  keys: glyph(<><rect x="1.75" y="3.75" width="12.5" height="8.5" rx="1.5" /><path d="M4.5 6.5h.01M7 6.5h.01M9.5 6.5h.01M12 6.5h.01M5 9.5h6" /></>),
  close: glyph(<path d="M4.5 4.5l7 7M11.5 4.5l-7 7" />),
  pin: glyph(<path d="M9.75 2.25l4 4-1.6.55-2.65 2.65.45 3.05-1.1 1.1L2.4 7.15l1.1-1.1 3.05.45L9.2 3.85zM5.35 10.65 2.25 13.75" />),
  flag: glyph(<path d="M4 14.25V2.25h8L10 5.5l2 3.25H4" />),
  tag: glyph(<><path d="M2.5 3.5a1 1 0 0 1 1-1h4.1c.27 0 .52.1.7.3l5 5a1 1 0 0 1 0 1.4l-4.1 4.1a1 1 0 0 1-1.4 0l-5-5a1 1 0 0 1-.3-.7z" /><path d="M5.5 5.5h.01" strokeWidth="1.8" /></>),
  compact: glyph(<path d="M2.5 8h11M8 1.75v3.5M6 3.5l2 2 2-2M8 14.25v-3.5M6 12.5l2-2 2 2" />),
  mates: filled(<path fillRule="evenodd" clipRule="evenodd" d="M10.993 10.014c1.103.065 1.872.353 2.422.786.46.361.718.796.875 1.101l.127.256c.072.142.14.354.19.518.058.189.118.409.172.613a40 40 0 0 1 .184.719l.012.049.003.012v.004a.75.75 0 0 1-1.456.354l-.001-.003-.003-.012-.012-.046-.041-.167c-.035-.14-.084-.329-.136-.525a18 18 0 0 0-.158-.564 4 4 0 0 0-.088-.266l-.13-.256c-.123-.239-.24-.43-.466-.607-.248-.196-.7-.416-1.582-.468L10.5 11.5c-1.145 0-1.69.255-1.975.479-.306.24-.413.502-.622.88l.001.001c.004-.006-.026.063-.083.25-.05.164-.104.363-.155.56-.05.196-.098.384-.132.523l-.039.166-.01.045-.003.012-.001.003a.75.75 0 0 1-1.461-.339v-.005l.004-.012.011-.05.042-.173c.035-.145.083-.342.137-.548.053-.205.114-.426.172-.617.05-.164.12-.385.203-.536.136-.248.402-.861 1.007-1.338C8.223 10.307 9.133 10 10.5 10zM5.716 6.013q.224.012.428.038a.75.75 0 0 1-.182 1.488 6 6 0 0 0-.716-.039c-1.151 0-1.603.257-1.806.443-.11.1-.19.218-.268.366-.04.077-.076.155-.12.25-.04.086-.09.195-.149.3l.001.001c.004-.006-.026.063-.083.25-.05.164-.104.363-.155.56-.05.196-.098.384-.132.523l-.039.166-.01.045-.003.012-.001.003a.75.75 0 0 1-1.461-.339v-.005l.004-.012.011-.05.042-.173c.035-.145.083-.342.137-.548.053-.205.114-.426.172-.617.05-.164.12-.385.203-.536.028-.051.058-.114.102-.208.04-.087.091-.2.152-.317.125-.239.301-.52.584-.778C3.008 6.304 3.885 6 5.247 6zM10.5 5a2 2 0 1 1 0 4 2 2 0 0 1 0-4m-5-4a2 2 0 1 1 0 4 2 2 0 0 1 0-4" />),
  agent: filled(<><path fillRule="evenodd" clipRule="evenodd" d="M11.75 1A3.25 3.25 0 0 1 15 4.25v1.5a.75.75 0 0 1-1.5 0v-1.5a1.75 1.75 0 0 0-1.75-1.75h-7.5A1.75 1.75 0 0 0 2.5 4.25v7.5c0 .966.784 1.75 1.75 1.75h1.5a.75.75 0 0 1 0 1.5h-1.5A3.25 3.25 0 0 1 1 11.75v-7.5A3.25 3.25 0 0 1 4.25 1z" /><path fillRule="evenodd" clipRule="evenodd" d="M6.053 7.299a.985.985 0 0 1 1.246-1.246l7.026 2.343c.834.277.916 1.424.13 1.817l-2.534 1.267a1 1 0 0 0-.441.44l-1.267 2.535c-.393.786-1.54.704-1.817-.13z" /></>),
  watch: filled(<path fillRule="evenodd" clipRule="evenodd" d="M3.647 2.242 1.16 11A3 3 0 0 0 1 12a3 3 0 1 0 6 0V9.5c0-.466.323-.978.788-1q.212-.01.424 0c.465.022.788.534.788 1V12a3 3 0 1 0 6 0 3 3 0 0 0-.16-1l-2.487-8.758A1.709 1.709 0 0 0 9 2.709v1.425A3.6 3.6 0 0 0 8 4c-.364 0-.706.049-1 .134V2.709a1.709 1.709 0 0 0-3.353-.467M2.5 12a1.5 1.5 0 1 1 3 0 1.5 1.5 0 0 1-3 0m9.5-1.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3" />),
  workflow: filled(<><path d="M3 5a2 2 0 1 0 0-4 2 2 0 0 0 0 4m10 10a2 2 0 1 0 0-4 2 2 0 0 0 0 4M11.75 3.75h-5a.75.75 0 0 1 0-1.5h5A3.25 3.25 0 0 1 12 8.74V7.233a1.75 1.75 0 0 0-.25-3.482M4 7.26a3.25 3.25 0 0 0 .25 6.49h5a.75.75 0 0 0 0-1.5h-5A1.75 1.75 0 0 1 4 8.768z" /><path d="M7.62 5.157 5.157 7.62c-.21.21-.21.55 0 .76l2.463 2.463c.21.21.55.21.76 0l2.463-2.463c.21-.21.21-.55 0-.76L8.38 5.157a.537.537 0 0 0-.76 0" /></>),
  shell: (
    <svg className="glyph" width="16" height="16" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeLinecap="round">
      <clipPath id="shell-outside"><path clipRule="evenodd" d={`M0 0H14V14H0Z${PROMPT}`} /></clipPath>
      <path d="M7.75 11.875H11.875" strokeWidth="1.3125" />
      <path d={PROMPT} strokeWidth="2.625" clipPath="url(#shell-outside)" />
    </svg>
  ),
  clock: glyph(<><circle cx="8" cy="8" r="5.75" /><path d="M8 5v3.25l2 1.25" /></>),
  circle: glyph(<circle cx="8" cy="8" r="5.75" />), // an issue, before Open issue…'s box
  // A chat message's Copy, and the tick it shows once copied, drawn as claude.ai's (1 Nov).
  copy: glyph(<><rect x="5.75" y="5.75" width="8" height="8" rx="1.75" /><path d="M10.25 5.75V4A1.75 1.75 0 0 0 8.5 2.25H4A1.75 1.75 0 0 0 2.25 4v4.5c0 .97.78 1.75 1.75 1.75h1.75" /></>),
  check: glyph(<path d="M3.5 8.25l3 3 6-6.5" />),
  server: glyph(<><rect x="2.25" y="2.25" width="11.5" height="4.75" rx="1.25" /><rect x="2.25" y="9" width="11.5" height="4.75" rx="1.25" /><path d="M4.75 4.625h.01M4.75 11.375h.01" /></>),
  badge: filled(<path fillRule="evenodd" clipRule="evenodd" d="M8 1.5a6.5 6.5 0 1 1 0 13 6.5 6.5 0 0 1 0-13Zm2.97 4.47a.75.75 0 0 0-1.06.06L7.2 9.06 6.03 7.97a.75.75 0 1 0-1.02 1.1l1.73 1.6a.75.75 0 0 0 1.07-.05l3.22-3.6a.75.75 0 0 0-.06-1.05Z" />),
  // A diff's row of hidden lines (sessions/Changes.tsx), desk's own: 20 lines down from the change above it, 20 up from
  // the change below it, or all of them; the bar is where they open from.
  openDown: glyph(<path d="M4 3h8M8 5.5v7M5.5 10 8 12.5 10.5 10" />),
  openUp: glyph(<path d="M4 13h8M8 10.5v-7M5.5 6 8 3.5 10.5 6" />),
  openAll: glyph(<path d="M4 8h8M8 5.5V1.75M6 3.75l2-2 2 2M8 10.5v3.75M6 12.25l2 2 2-2" />),
  // A file's Whole file (sessions/Changes.tsx): the file with its lines.
  wholeFile: glyph(<><path d="M9 1.75H4.75a1.25 1.25 0 0 0-1.25 1.25v10c0 .69.56 1.25 1.25 1.25h6.5c.69 0 1.25-.56 1.25-1.25V5.25z" /><path d="M9 1.75v3.5h3.5M5.75 7.75h4.5M5.75 10h4.5M5.75 12.25h2.5" /></>),
};

export const small = (g: ReactElement<{ width?: number; height?: number }>) => cloneElement(g, { width: 14, height: 14 });

export const TICK = (
  <svg className="tick" viewBox="0 0 16 16" width="16" height="16">
    <path d="M3.75 7.75L7 11.25l5.25-6.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);
export const CROSS = <svg width="12" height="12" viewBox="0 0 16 16" fill="currentColor"><path d="M2.97 2.97a.75.75 0 0 1 1.06 0L8 6.94l3.97-3.97a.75.75 0 1 1 1.06 1.06L9.06 8l3.97 3.97a.75.75 0 1 1-1.06 1.06L8 9.06l-3.97 3.97a.75.75 0 0 1-1.06-1.06L6.94 8 2.97 4.03a.75.75 0 0 1 0-1.06z" /></svg>;
export const LEFT = <svg width="16" height="16" viewBox="0 0 16 16"><path d="M10 4L6 8l4 4" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" /></svg>;
export const RIGHT = <svg width="16" height="16" viewBox="0 0 16 16"><path d="M6 4l4 4-4 4" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" /></svg>;
export const SELECT_CARET = <svg width="9" height="5" viewBox="0 0 9 5" fill="currentColor"><path d="M1.915.557a.667.667 0 0 0-.943.943l2.862 2.862a.942.942 0 0 0 1.333 0L8.028 1.5a.667.667 0 0 0-.943-.943L4.5 3.14 1.915.557Z" /></svg>;

export const CHEVRON = (
  <svg className="chev" viewBox="0 0 16 16" width="12" height="12">
    <path d="M6 4l4 4-4 4" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);
// Linear's triangle beside a group's or a section's heading (macros.html's toggle and fold).
export const TRIANGLE = (
  <svg width="16" height="16" viewBox="0 0 16 16">
    <path fill="currentColor" d="M6.75194 10.6239C6.41861 10.8183 6 10.5779 6 10.192V5.80802C6 5.42212 6.41861 5.18169 6.75194 5.37613L10.5096 7.56811C10.8404 7.76105 10.8404 8.23895 10.5096 8.43189L6.75194 10.6239Z" />
  </svg>
);
export const PLUS = (
  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round"><path d="M8 3.5v9M3.5 8h9" /></svg>
);

// The … of an issue's Actions, in its page's top bar and in its chat's head on Issue.
export const MORE_ICON = (
  <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor"><circle cx="3.5" cy="8" r="1.25" /><circle cx="8" cy="8" r="1.25" /><circle cx="12.5" cy="8" r="1.25" /></svg>
);

// Slack's mark in its four colours, as Slack's brand draws it (the paths are Simple Icons'): on a Slack row's badge, its
// thread's head, a Slack thread's card in a chat and your box to it: "inside inbox, with slack icon" (the user, 3 Nov).
const SLACK_PATHS = [
  "M5.042 15.165a2.528 2.528 0 0 1-2.52 2.523A2.528 2.528 0 0 1 0 15.165a2.527 2.527 0 0 1 2.522-2.52h2.52v2.52zM6.313 15.165a2.527 2.527 0 0 1 2.521-2.52 2.527 2.527 0 0 1 2.521 2.52v6.313A2.528 2.528 0 0 1 8.834 24a2.528 2.528 0 0 1-2.521-2.522v-6.313z",
  "M8.834 5.042a2.528 2.528 0 0 1-2.521-2.52A2.528 2.528 0 0 1 8.834 0a2.528 2.528 0 0 1 2.521 2.522v2.52H8.834zM8.834 6.313a2.528 2.528 0 0 1 2.521 2.521 2.528 2.528 0 0 1-2.521 2.521H2.522A2.528 2.528 0 0 1 0 8.834a2.528 2.528 0 0 1 2.522-2.521h6.312z",
  "M18.956 8.834a2.528 2.528 0 0 1 2.522-2.521A2.528 2.528 0 0 1 24 8.834a2.528 2.528 0 0 1-2.522 2.521h-2.522V8.834zM17.688 8.834a2.528 2.528 0 0 1-2.523 2.521 2.527 2.527 0 0 1-2.52-2.521V2.522A2.527 2.527 0 0 1 15.165 0a2.528 2.528 0 0 1 2.523 2.522v6.312z",
  "M15.165 18.956a2.528 2.528 0 0 1 2.523 2.522A2.528 2.528 0 0 1 15.165 24a2.527 2.527 0 0 1-2.52-2.522v-2.522h2.52zM15.165 17.688a2.527 2.527 0 0 1-2.52-2.523 2.526 2.526 0 0 1 2.52-2.52h6.313A2.527 2.527 0 0 1 24 15.165a2.528 2.528 0 0 1-2.522 2.523h-6.313z",
];
const SLACK_FILLS = ["var(--slack-red)", "var(--slack-blue)", "var(--slack-green)", "var(--slack-yellow)"];
export const slackMark = (px: number) => (
  <svg width={px} height={px} viewBox="0 0 24 24">{SLACK_PATHS.map((d, i) => <path key={i} d={d} style={{ fill: SLACK_FILLS[i] }} />)}</svg>
);

// Jira's mark, three diamonds stepping down: Atlassian's blue, in the one colour so it reads at 10 to 12 px.
export const jiraMark = (px: number) => (
  <svg width={px} height={px} viewBox="0 0 24 24" style={{ fill: "var(--jira-blue)" }}><path d="M11.53 2a4.35 4.35 0 0 0 4.35 4.35h1.78v1.7A4.35 4.35 0 0 0 22 12.4V2.84A.84.84 0 0 0 21.16 2zM6.77 6.8a4.36 4.36 0 0 0 4.35 4.34h1.78v1.72a4.36 4.36 0 0 0 4.34 4.34V7.63a.84.84 0 0 0-.83-.83zM2 11.6a4.35 4.35 0 0 0 4.35 4.35h1.78v1.7A4.35 4.35 0 0 0 12.48 22v-9.57a.84.84 0 0 0-.84-.84z" /></svg>
);

// GitHub's mark, Primer's mark-github-16 octicon, in the text's colour as GitHub draws it on either theme.
export const githubMark = (px: number) => (
  <svg width={px} height={px} viewBox="0 0 16 16" fill="currentColor"><path d="M6.766 11.328c-2.063-.25-3.516-1.734-3.516-3.656 0-.781.281-1.625.75-2.188-.203-.515-.172-1.609.063-2.062.625-.078 1.468.25 1.968.703.594-.187 1.219-.281 1.985-.281.765 0 1.39.094 1.953.265.484-.437 1.344-.765 1.969-.687.218.422.25 1.515.046 2.047.5.593.766 1.39.766 2.203 0 1.922-1.453 3.375-3.547 3.64.531.344.89 1.094.89 1.954v1.625c0 .468.391.734.86.547C13.781 14.359 16 11.53 16 8.03 16 3.61 12.406 0 7.984 0 3.563 0 0 3.61 0 8.031a7.88 7.88 0 0 0 5.172 7.422c.422.156.828-.125.828-.547v-1.25c-.219.094-.5.156-.75.156-1.031 0-1.64-.562-2.078-1.609-.172-.422-.36-.672-.719-.719-.187-.015-.25-.093-.25-.187 0-.188.313-.328.625-.328.453 0 .844.281 1.25.86.313.452.64.655 1.031.655s.641-.14 1-.5c.266-.265.47-.5.657-.656" /></svg>
);

export const deskMark = (px: number) => (
  <svg width={px} height={px} viewBox="64 64 384 384" fill="none" stroke="currentColor" strokeWidth="1">
    {["M251.3 64.1A192 192 0 0 0 105.9 375.8Z", "M260.7 64.1A192 192 0 0 1 406.1 375.8Z", "M110.2 380.9A192 192 0 0 0 401.8 380.9L256 300Z"].map((d) => <path key={d} d={d} vectorEffect="non-scaling-stroke" />)}
  </svg>
);

// The sidebar's three, Linear's own, read off linear.app's sidebar on 17 Nov: Inbox, a team's Issues, and Agent, whose
// chats are what desk's Chats are ("can you clone linear's icons for stuff?", the user).
const DESK_INBOX = <svg viewBox="0 0 16 16" fill="currentColor"><path fillRule="evenodd" clipRule="evenodd" d="M11.0069 1.00879C12.0235 1.09224 12.8967 1.78967 13.1944 2.78027L14.8907 8.42871C15.0034 8.80411 15.0258 9.20103 14.9571 9.58691L14.5069 12.1143L14.4375 12.4219C14.0542 13.8306 12.8312 14.8559 11.378 14.9863L11.0625 15H4.92875L4.6143 14.9863C3.16087 14.8561 1.93819 13.8307 1.55473 12.4219L1.48539 12.1143L1.03422 9.58691C0.974045 9.24914 0.984493 8.90311 1.06352 8.57031L1.1016 8.42871L2.79691 2.78027C3.09453 1.78948 3.96862 1.09214 4.98539 1.00879L5.19047 1H10.8018L11.0069 1.00879ZM2.96098 11.8516C3.13119 12.8053 3.96043 13.4999 4.92875 13.5H11.0625C12.031 13.5 12.8611 12.8054 13.0313 11.8516L13.2715 10.5H11.6211C11.2249 10.5 10.8512 10.6738 10.5957 10.9697L10.4932 11.1035C10.1201 11.6634 9.49195 11.9999 8.81938 12H7.17191C6.54154 11.9998 5.95019 11.7042 5.57133 11.2061L5.49809 11.1035C5.24687 10.7266 4.82396 10.5 4.37113 10.5H2.71977L2.96098 11.8516ZM5.19047 2.5C4.80433 2.50005 4.45748 2.72173 4.29203 3.06055L4.23246 3.21191L2.53715 8.86035C2.5234 8.90613 2.514 8.95293 2.50688 9H4.37113C5.32524 9.00001 6.21689 9.47715 6.74613 10.2715L6.78422 10.3223C6.88083 10.4341 7.02214 10.4998 7.17191 10.5H8.81938C8.99076 10.4999 9.15106 10.4142 9.24613 10.2715L9.34965 10.126C9.88713 9.41919 10.7268 9 11.6211 9H13.4854C13.4785 8.95295 13.4689 8.90616 13.4551 8.86035L11.7588 3.21191C11.6318 2.78947 11.2427 2.50018 10.8018 2.5H5.19047Z" /></svg>;
const DESK_ISSUES = <svg viewBox="0 0 16 16" fill="currentColor"><path fillRule="evenodd" clipRule="evenodd" d="M13.25 5.25C14.2165 5.25 15 6.0335 15 7V11.75C15 13.5449 13.5449 15 11.75 15H6.75C5.7835 15 5 14.2165 5 13.25C5 12.8358 5.33579 12.5 5.75 12.5C6.16421 12.5 6.5 12.8358 6.5 13.25C6.5 13.3881 6.61193 13.5 6.75 13.5H11.75C12.7165 13.5 13.5 12.7165 13.5 11.75V7C13.5 6.86193 13.3881 6.75 13.25 6.75C12.8358 6.75 12.5 6.41421 12.5 6C12.5 5.58579 12.8358 5.25 13.25 5.25Z" /><path fillRule="evenodd" clipRule="evenodd" d="M8.1543 1.00391C9.73945 1.08421 11 2.39489 11 4V8L10.9961 8.1543C10.9184 9.68834 9.68834 10.9184 8.1543 10.9961L8 11H4L3.8457 10.9961C2.31166 10.9184 1.08163 9.68834 1.00391 8.1543L1 8V4C1 2.39489 2.26055 1.08421 3.8457 1.00391L4 1H8L8.1543 1.00391ZM4 2.5C3.17157 2.5 2.5 3.17157 2.5 4V8C2.5 8.82843 3.17157 9.5 4 9.5H8C8.82843 9.5 9.5 8.82843 9.5 8V4C9.5 3.17157 8.82843 2.5 8 2.5H4Z" /></svg>;
// VS Code's Extensions icon, its three squares and the fourth set off up and to the right, drawn in the rail's 16px.
const DESK_EXTENSIONS = (
  <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round">
    <rect x="1.75" y="4.25" width="4.5" height="4.5" rx="1" /><rect x="1.75" y="9.75" width="4.5" height="4.5" rx="1" />
    <rect x="7.25" y="9.75" width="4.5" height="4.5" rx="1" /><rect x="9.75" y="1.75" width="4.5" height="4.5" rx="1" />
  </svg>
);
const DESK_CHATS = <svg viewBox="0 0 16 16" fill="currentColor"><path d="M4.07132 3.8283C4.04394 3.81721 4.01406 3.81379 3.98488 3.8184C3.95566 3.82301 3.92826 3.83551 3.90561 3.85453C3.88297 3.87356 3.86594 3.8984 3.85636 3.92639C3.84678 3.95437 3.84501 3.98443 3.85124 4.01335L5.80802 13.1405C5.81898 13.1915 5.83884 13.2155 5.85542 13.2298C5.87605 13.2476 5.9078 13.2631 5.94754 13.268C5.98728 13.2729 6.0217 13.2654 6.04578 13.2532C6.06507 13.2434 6.08993 13.2252 6.11273 13.1784L7.83779 9.64746C8.05513 9.20258 8.45077 8.87059 8.92663 8.73378L12.7035 7.64791C12.7535 7.63353 12.776 7.61215 12.789 7.59475C12.8052 7.57307 12.8186 7.54044 12.8207 7.50049C12.8228 7.46054 12.813 7.42669 12.7992 7.40342C12.788 7.38476 12.7681 7.36116 12.7199 7.34158L4.07132 3.8283C4.07129 3.82829 4.07135 3.82832 4.07132 3.8283ZM3.75083 2.33677C4.04945 2.2896 4.35527 2.32474 4.63541 2.43841L13.2843 5.95183C13.2843 5.95184 13.2843 5.95183 13.2843 5.95183C14.747 6.54596 14.6351 8.65343 13.1179 9.08953L9.34109 10.1754C9.27311 10.1949 9.21659 10.2424 9.18554 10.3059L7.46077 13.8363C7.46072 13.8364 7.46082 13.8362 7.46077 13.8363C6.76755 15.2562 4.67275 14.9979 4.34147 13.4555L2.38492 4.3294C2.38489 4.32925 2.38495 4.32956 2.38492 4.3294C2.32134 4.03401 2.33935 3.72642 2.43722 3.44054C2.53514 3.15452 2.70919 2.90061 2.94065 2.70612C3.17211 2.51164 3.45221 2.38394 3.75083 2.33677Z" /></svg>;

export const RailIcon = observer(function RailIcon({ which, className }: { which: keyof typeof NOEL_RAIL; className?: string }) {
  const icon = (extras.icons === "noel" ? NOEL_RAIL : DESK_RAIL)[which] as ReactElement<{ className?: string }>;
  return className ? cloneElement(icon, { className }) : icon;
});
const DESK_RAIL = { inbox: DESK_INBOX, issues: DESK_ISSUES, chats: DESK_CHATS, extensions: DESK_EXTENSIONS };
export const INBOX_ICON = <RailIcon which="inbox" />;
export const ISSUES_ICON = <RailIcon which="issues" />;
export const CHATS_ICON = <RailIcon which="chats" />;
export const EXTENSIONS_ICON = <RailIcon which="extensions" />;

export const BELL = <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor"><path fillRule="evenodd" clipRule="evenodd" d="M8 1C10.347 1.00026 12.25 2.90296 12.25 5.25V5.92969C12.25 6.76016 12.5519 7.56241 13.0986 8.1875L13.499 8.64551C13.822 9.01469 14.001 9.48899 14.001 9.97949V11.6162C14.0009 12.2422 13.4922 12.7497 12.8662 12.75H10.7021C10.4668 14.0298 9.34788 15 8 15C6.65212 15 5.53316 14.0298 5.29785 12.75H3.13477C2.50865 12.7499 2.00014 12.2423 2 11.6162V9.97949C2 9.48895 2.17898 9.01472 2.50195 8.64551L2.90234 8.18848C3.44909 7.56333 3.75098 6.7602 3.75098 5.92969V5.25C3.75098 2.90295 5.65302 1.00026 8 1ZM6.85547 12.75C7.04848 13.1912 7.48763 13.5 8 13.5C8.51237 13.5 8.95152 13.1912 9.14453 12.75H6.85547ZM8 2.5C6.48144 2.50026 5.25098 3.73138 5.25098 5.25V5.92969C5.25098 7.12346 4.81717 8.27722 4.03125 9.17578L3.63086 9.63281C3.54706 9.72861 3.50098 9.85222 3.50098 9.97949V11.25H12.501V9.97949C12.501 9.85232 12.4538 9.72856 12.3701 9.63281L11.9697 9.17578C11.1836 8.27722 10.75 7.12362 10.75 5.92969V5.25C10.75 3.73138 9.51855 2.50026 8 2.5Z" /></svg>;
export const BELL_OFF = (
  <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor"><path fillRule="evenodd" clipRule="evenodd" d="M8 1C10.347 1.00026 12.25 2.90296 12.25 5.25V5.92969C12.25 6.76016 12.5519 7.56241 13.0986 8.1875L13.499 8.64551C13.822 9.01469 14.001 9.48899 14.001 9.97949V11.6162C14.0009 12.2422 13.4922 12.7497 12.8662 12.75H10.7021C10.4668 14.0298 9.34788 15 8 15C6.65212 15 5.53316 14.0298 5.29785 12.75H3.13477C2.50865 12.7499 2.00014 12.2423 2 11.6162V9.97949C2 9.48895 2.17898 9.01472 2.50195 8.64551L2.90234 8.18848C3.44909 7.56333 3.75098 6.7602 3.75098 5.92969V5.25C3.75098 2.90295 5.65302 1.00026 8 1ZM6.85547 12.75C7.04848 13.1912 7.48763 13.5 8 13.5C8.51237 13.5 8.95152 13.1912 9.14453 12.75H6.85547ZM8 2.5C6.48144 2.50026 5.25098 3.73138 5.25098 5.25V5.92969C5.25098 7.12346 4.81717 8.27722 4.03125 9.17578L3.63086 9.63281C3.54706 9.72861 3.50098 9.85222 3.50098 9.97949V11.25H12.501V9.97949C12.501 9.85232 12.4538 9.72856 12.3701 9.63281L11.9697 9.17578C11.1836 8.27722 10.75 7.12362 10.75 5.92969V5.25C10.75 3.73138 9.51855 2.50026 8 2.5Z" /><path d="M2.5 2.5l11 11" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" /></svg>
);

const PR_OPEN = ['M12.5 10C13.8807 10 15 11.1193 15 12.5C15 13.8807 13.8807 15 12.5 15C11.1193 15 10 13.8807 10 12.5C10 11.1193 11.1193 10 12.5 10ZM12.5 11.5C11.9477 11.5 11.5 11.9477 11.5 12.5C11.5 13.0523 11.9477 13.5 12.5 13.5C13.0523 13.5 13.5 13.0523 13.5 12.5C13.5 11.9477 13.0523 11.5 12.5 11.5Z', 'M3.5 4.5C3.91414 4.50009 4.25 4.83584 4.25 5.25V14.249C4.24982 14.663 3.91403 14.9989 3.5 14.999C3.0859 14.999 2.75018 14.6631 2.75 14.249V5.25C2.75 4.83579 3.08579 4.5 3.5 4.5Z', 'M10 2.75C11.7949 2.75 13.25 4.20507 13.25 6V10.75C13.25 11.1642 12.9142 11.5 12.5 11.5C12.0858 11.5 11.75 11.1642 11.75 10.75V6C11.75 5.0335 10.9665 4.25 10 4.25H8C7.58579 4.25 7.25 3.91421 7.25 3.5C7.25 3.08579 7.58579 2.75 8 2.75H10Z', 'M3.5 1C4.88071 1 6 2.11929 6 3.5C6 4.88071 4.88071 6 3.5 6C2.11929 6 1 4.88071 1 3.5C1 2.11929 2.11929 1 3.5 1ZM3.5 2.5C2.94772 2.5 2.5 2.94772 2.5 3.5C2.5 4.05228 2.94772 4.5 3.5 4.5C4.05228 4.5 4.5 4.05228 4.5 3.5C4.5 2.94772 4.05228 2.5 3.5 2.5Z'];
const PR_COLOUR = { open: "var(--success)", draft: "var(--text-4)", merged: "var(--state-waiting)", closed: "var(--danger)" } as const;
const ring = (cx: number, cy: number) => <circle key={`${cx}-${cy}`} cx={cx} cy={cy} r="1.75" />;
export const prGlyph = (state?: string) => {
  const style = { color: PR_COLOUR[state as keyof typeof PR_COLOUR] ?? "var(--text-3)" };
  if (state === "open") return <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" style={style}>{PR_OPEN.map((d) => <path key={d} fillRule="evenodd" clipRule="evenodd" d={d} />)}</svg>;
  const stroke = { fill: "none", stroke: "currentColor", strokeWidth: 1.5, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
  if (state === "draft") return <svg width="16" height="16" viewBox="0 0 16 16" style={style}><g {...stroke}>{ring(3.5, 3.5)}{ring(12.5, 12.5)}<path d="M3.5 5.25V14.25" /></g><circle cx="12.5" cy="4.5" r="0.9" fill="currentColor" /><circle cx="12.5" cy="8" r="0.9" fill="currentColor" /></svg>;
  if (state === "merged") return <svg width="16" height="16" viewBox="0 0 16 16" style={style}><g {...stroke}>{ring(3.5, 3.5)}{ring(3.5, 12.5)}{ring(12.5, 8.5)}<path d="M3.5 5.25V10.75M3.5 5.25c0 2.2 1.4 3.25 3.5 3.25h3.75" /></g></svg>;
  return <svg width="16" height="16" viewBox="0 0 16 16" style={style}><g {...stroke}>{ring(3.5, 3.5)}{ring(12.5, 12.5)}<path d="M3.5 5.25V14.25M10.5 3L14.5 7M14.5 3L10.5 7M12.5 10.75V8.5" /></g></svg>;
};
