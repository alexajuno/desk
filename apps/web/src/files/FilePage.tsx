// An issue's own Markdown or D2 file, drawn as a document (templates/file.html), with its contents beside it when it
// has headings. The top bar's Read mode switches documents to the reading rules (big text, about 66 characters a line),
// remembered in this browser; a link to a heading unfolds the sections it sits in.
import * as stylex from "@stylexjs/stylex";
import { observer } from "mobx-react-lite";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useParams } from "react-router";
import { usePage } from "../api/page";
import { Bar, BarLink, BarSep, Scroll } from "../ui/Page";
import { issues } from "../store/issues";
import { showFolded, unfoldTo } from "../ui/folds";
import { sx } from "../ui/sx";
import { ToggleButton } from "../ui/ToggleButton";
import { color, type } from "../ui/tokens.stylex";

type FileData = {
  issue: { slug: string; title: string };
  name: string;
} & ({ editor: { viewType: string; displayName: string } } | { editor?: undefined; body: string; toc: string });

const room = (scroll: Element) => scroll.scrollHeight - scroll.clientHeight || 1;

function ReadToggle({ on, set }: { on: boolean; set: (on: boolean) => void }) {
  return (
    <ToggleButton on={on} title="Big text for reading, remembered in this browser" onClick={() => set(!on)}>
      <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round"><path d="M8 4.2C6.6 3.2 4.6 2.8 2 3v9c2.6-.2 4.6.2 6 1.2 1.4-1 3.4-1.4 6-1.2V3c-2.6-.2-4.6.2-6 1.2zM8 4.2v9" /></svg>
      Read mode</ToggleButton>
  );
}

export const FilePage = observer(function FilePage() {
  const { slug = "", name = "" } = useParams();
  const { data, error } = usePage<FileData>(`/api/page/file/${slug}/${encodeURIComponent(name)}`, issues.files.get(slug) ?? 0);
  useEffect(() => { if (data) document.title = `${data.name} · ${data.issue.title} · desk`; }, [data]);
  const [read, setRead] = useState(() => document.documentElement.classList.contains("read-mode"));
  const at = useRef<number | null>(null);
  const toggle = (now: boolean) => {
    const scroll = document.querySelector(".scroll");
    at.current = scroll ? scroll.scrollTop / room(scroll) : null;
    document.documentElement.classList.toggle("read-mode", now);
    if (now) localStorage.readMode = "1";
    else delete localStorage.readMode;
    setRead(now);
  };
  useLayoutEffect(() => {
    const scroll = document.querySelector(".scroll");
    if (scroll && at.current !== null) scroll.scrollTop = at.current * room(scroll);
    at.current = null;
  }, [read]);
  useLayoutEffect(() => {
    if (!data || data.editor) return;
    showFolded();
    if (location.hash) {
      const target = document.getElementById(decodeURIComponent(location.hash.slice(1)));
      unfoldTo(target);
      target?.scrollIntoView();
    }
  }, [data]);
  return (
    <>
      <Bar crumb={<><BarLink to="/issues">Issues</BarLink><BarSep /><BarLink to={`/issue/${slug}`}>{data?.issue.title}</BarLink><BarSep /><span>{name}</span></>}
        tools={data?.editor ? null : <ReadToggle on={read} set={toggle} />} />
      {data?.editor ? (
        <iframe {...stylex.props(s.frame)} aria-label={data.name} src={`/api/editors/${data.issue.slug}/${encodeURIComponent(data.name)}`} />
      ) : (
        <Scroll>
          {error && !data && <p {...stylex.props(s.error)}>{error}</p>}
          {data && (
            <>
              {data.toc.includes("<li>") && <aside {...sx("onpage", s.onpage)} dangerouslySetInnerHTML={{ __html: `<div class="onpage-label">On this page</div>${data.toc}` }} />}
              <div {...sx("doc", s.doc, read && s.docRead, data.toc.includes("<li>") && s.docBeside, data.toc.includes("<li>") && read && s.docBesideRead)}
                dangerouslySetInnerHTML={{ __html: data.body }} />
            </>
          )}
        </Scroll>
      )}
    </>
  );
});

const WIDE = "@media (min-width: 1300px)";

const s = stylex.create({
  frame: { flex: 1, width: "100%", minHeight: 0, borderWidth: 0, borderStyle: "none", borderColor: "currentcolor" },
  error: { padding: 24, color: color["--text-3"] },
  onpage: {
    marginTop: 0,
    marginRight: 0,
    marginBottom: 32,
    marginLeft: 0,
    fontSize: type["--font-size-sm"],
    lineHeight: 1.5,
    position: { default: null, [WIDE]: "fixed" },
    top: { default: null, [WIDE]: 64 },
    right: { default: null, [WIDE]: 28 },
    width: { default: null, [WIDE]: 210 },
    maxHeight: { default: null, [WIDE]: "calc(100vh - 100px)" },
    overflowX: { default: null, [WIDE]: "auto" },
    overflowY: { default: null, [WIDE]: "auto" },
  },
  doc: {
    maxWidth: 560,
    marginTop: 0,
    marginRight: "auto",
    marginBottom: 0,
    marginLeft: "auto",
    paddingTop: 32,
    paddingRight: 24,
    paddingBottom: 120,
    paddingLeft: 24,
    fontSize: type["--font-size-lg"],
    lineHeight: "24px",
    letterSpacing: "-0.1px",
    color: color["--text-2"],
  },
  docRead: { maxWidth: "66ch", fontSize: 20, lineHeight: 1.6, letterSpacing: "normal" },
  docBeside: {
    marginRight: { default: "auto", [WIDE]: 250 },
    marginLeft: { default: "auto", [WIDE]: "max(24px, calc((100% - 560px - 250px) / 2))" },
  },
  docBesideRead: { marginLeft: { default: "auto", [WIDE]: "max(24px, calc((100% - 66ch - 250px) / 2))" } },
});
