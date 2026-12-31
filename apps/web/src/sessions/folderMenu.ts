// The folder picker, which completes paths from ~/ as a shell does (the server's GET /api/folders).
import { GLYPH } from "../ui/icons";
import { openMenu } from "../ui/menu";

export function folderMenu(current: string, anchor: Element, set: (folder: string) => unknown, onClose?: () => void) {
  openMenu({
    anchor, onClose, filter: "input", className: "folders", query: "~/", placeholder: "~/path", empty: "No folder matches",
    items: async (q) => ((await (await fetch(`/api/folders?q=${encodeURIComponent(fromHome(q))}`)).json()) as string[])
      .map((path) => ({ icon: GLYPH.folder, label: path, current: path === current, run: () => set(path) })),
    onTab: (item, setQuery, shown, typed) => {
      const path = fromHome(typed), inside = shown.filter((row) => slashed(row.label) !== path);
      const common = inside.length > 1 ? sharedStart(inside.map((row) => row.label)) : "";
      const next = inside.length === 1 ? inside[0] : inside.find((row) => row === item);
      if (common.length > path.length) setQuery(common);
      else if (next) setQuery(slashed(next.label));
    },
    onEnter: (typed) => set(fromHome(typed)),
  });
}

const fromHome = (typed: string) => (/^[~/]/.test(typed.trim()) ? typed.trim() : `~/${typed.trim()}`);
const slashed = (folder: string) => (folder.endsWith("/") ? folder : `${folder}/`);

const sharedStart = (texts: string[]) => texts.reduce((common, text) => {
  let n = 0;
  while (n < common.length && common[n] === text[n]) n++;
  return common.slice(0, n);
});
