import { go } from "../app/nav";
import { CLOSED } from "../lib/desk";
import { appActions } from "../search/actions";
import { catalog, findChats, fold } from "../search/chats";
import { closeSearch } from "../search/SearchBox";
import { issues } from "../store/issues";
import { closeMenu } from "../ui/menu";
import { toast } from "../ui/toast";
import { openSession } from "./Dock";
import { voice } from "./voice";
import { exactAction, fuzzyAction, parse } from "./voiceMatch";

interface Found { kind: "chats" | "issues"; hits: { key: string; title: string; session?: string }[] }

function moved(to: () => unknown) {
  voice.carry();
  closeMenu();
  closeSearch();
  void to();
}

function openIssue(slug: string) {
  const session = issues.sessionOf(slug);
  moved(() => (session ? openSession(session, slug) : go(`/issue/${slug}`)));
  toast(`Opened ${[issues.idOf(slug), issues.bySlug.get(slug)?.title].filter(Boolean).join(" ")}`);
}

function openChat(session: string, title: string) {
  const slug = issues.issueOf(session);
  if (slug) return openIssue(slug);
  moved(() => openSession(session));
  toast(`Opened ${title}`);
}

async function openTitled(words: string): Promise<boolean> {
  await catalog.load();
  const chat = findChats(catalog.rows, words, 1).hits[0];
  if (chat) {
    openChat(chat.session, catalog.rows.find((c) => c.id === chat.session)!.title);
    return true;
  }
  const rows = [...issues.bySlug.values()]
    .sort((a, b) => Number(CLOSED.includes(a.state)) - Number(CLOSED.includes(b.state)) || (b.num ?? 0) - (a.num ?? 0))
    .map((i) => ({ id: i.slug, title: i.title, folded: fold(i.title), folder: "", age: "", issue: null }));
  const slug = findChats(rows, words, 1).hits[0]?.session;
  if (slug) {
    openIssue(slug);
    return true;
  }
  const { kinds }: { kinds: Found[] } = await fetch(`/api/page/search?${new URLSearchParams({ q: words })}`).then((r) => r.json());
  for (const group of kinds) {
    const hit = group.hits.find((h) => h.title.includes("<mark>"));
    if (!hit) continue;
    if (group.kind === "issues") openIssue(hit.key);
    else openChat(hit.session!, hit.title.replace(/<\/?mark>/g, "").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&"));
    return true;
  }
  return false;
}

async function run(command: string, said: string) {
  const intent = parse(command), { ear } = voice;
  const nothing = () => toast(`Nothing matched “${said}”`);
  switch (intent.kind) {
    case "stop":
      voice.stop();
      return toast("Stopped dictating");
    case "back":
      if (!history.state?.idx) return toast("Nothing to go back to");
      moved(() => history.back());
      return toast("Went back");
    case "send":
      if (!ear) return toast("No chat here to send to");
      if (!ear.text().trim()) return toast("Nothing to send");
      ear.send();
      return toast("Sent");
    case "clear":
      if (!ear) return toast("No chat here to clear");
      ear.clear();
      return toast("Cleared the box");
    case "number": {
      const slug = issues.slugOfId(`DESK-${intent.num}`);
      return slug ? openIssue(slug) : toast(`No DESK-${intent.num}. Heard “${said}”`);
    }
    case "name": {
      const actions = appActions();
      let action = exactAction(actions, intent.phrase, intent.name);
      if (!action && intent.title) {
        if (await openTitled(intent.title)) return;
      }
      action ??= fuzzyAction(actions, intent.name);
      if (!action) return nothing();
      moved(action.run);
      return toast(action.label.replace(/…$/, ""));
    }
  }
}

voice.onCommand = (command, said) => void run(command, said).catch(() => toast(`desk couldn't run “${said}”`));
