// seat, the router between the user's Claude profiles (~/projects/seat, a service of its own), as desk's extension: the
// live profile and its own numbers in the status bar, each after its word, a plan's 5-hour and Week or api's credits
// left ("A", the user, 2 Nov, on three mockups), and Switch Profile, a quick pick of the profiles with Auto switch,
// seat's own switching, under them. `seat ls --json` is the contract: desk never reads seat's files.
import { execFile } from "node:child_process";
import * as desk from "desk";

const EVERY = 60_000; // ms between readings; seat's daemon reads the meters itself each few minutes

interface Window {
  percent: number;
  resets: string | null; // ISO 8601; null once the window reset, until seat reads it again
}
interface Credits {
  budget: number; // dollars
  spent: number; // dollars, at list price, as seat counts them from the transcripts
  out: boolean; // the API said they are gone
}
interface Profile {
  name: string;
  kind: "plan" | "api";
  active: boolean;
  five_hour: Window | null; // null for api, and for a meter seat could not read
  week: Window | null;
  credits: Credits | null; // api's only
}
interface Seat {
  auto: boolean | null; // null from a seat before its api profile, whose JSON did not say
  profiles: Profile[];
}

// What `seat ls --json` prints, as seat's daemon last read it. A seat from before its api profile printed the accounts
// alone.
interface Meter { percent: number; resets_at: string | null }
interface Account { name: string; kind?: "plan" | "api"; active: boolean; five_hour: Meter | null; week: Meter | null; credits?: Credits | null }

function seat(args: string[]): Promise<string> {
  return new Promise((resolve, reject) => execFile("seat", args, { timeout: 30_000 }, (error, stdout, stderr) => {
    if (error) reject(new Error(`seat ${args.join(" ")}: ${(stderr || stdout).trim() || error.message}`));
    else resolve(stdout);
  }));
}

// A window whose reset passed since seat read it is unused.
function windowOf(m: Meter | null): Window | null {
  if (!m) return null;
  return m.resets_at && Date.parse(m.resets_at) > Date.now() ? { percent: Math.round(m.percent), resets: m.resets_at } : { percent: 0, resets: null };
}

async function read(): Promise<Seat> {
  const out = JSON.parse(await seat(["ls", "--json"])) as Account[] | { auto: boolean; accounts: Account[] };
  const [auto, accounts] = Array.isArray(out) ? [null, out] : [out.auto, out.accounts];
  return {
    auto,
    profiles: accounts.map((a) => ({ name: a.name, kind: a.kind ?? "plan", active: a.active, five_hour: windowOf(a.five_hour), week: windowOf(a.week), credits: a.credits ?? null })),
  };
}

const dollars = (n: number) => `$${n >= 10 ? Math.round(n) : Math.max(n, 0).toFixed(2)}`;

// When a window resets, to the nearest minute: the time today, or the day and time when it is further off.
function resets(iso: string): string {
  const at = new Date(Math.round(new Date(iso).getTime() / 60_000) * 60_000), time = at.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false });
  return at.getTime() - Date.now() < 20 * 3600_000 ? time : `${at.toLocaleDateString([], { weekday: "short" })} ${time}`;
}

// A profile's own numbers, each a word, a ring of what is used and the number, leaving out any seat has no number for
// ("if 5 hour % is empty, it needs not to be displayed at all", the user, 15 Nov).
function meters(p: Profile): { word: string; percent: number; text: string; about: string }[] {
  if (p.kind === "api") {
    const c = p.credits;
    if (!c) return [];
    return [{ word: "Credits", percent: c.out ? 100 : Math.min(100, Math.round((c.spent / c.budget) * 100)), text: c.out ? "out" : `${dollars(c.budget - c.spent)} left`,
      about: c.out ? "the API said they are gone" : `$${c.spent.toFixed(2)} of ${dollars(c.budget)} spent` }];
  }
  const limit = (word: string, w: Window | null) => (w ? [{ word, percent: w.percent, text: `${w.percent}%`, about: w.resets ? `resets ${resets(w.resets)}` : "not started" }] : []);
  return [...limit("5-hour", p.five_hour), ...limit("Week", p.week)];
}

export async function activate(context: desk.ExtensionContext) {
  const item = desk.window.createStatusBarItem(desk.StatusBarAlignment.Right, 50);
  item.command = "seat.switchProfile";
  context.subscriptions.push(item);
  let now: Seat | null = null;
  const look = async () => {
    now = await read().catch((error: Error) => (console.error("desk: reading seat", error.message), null));
    const live = now?.profiles.find((p) => p.active);
    if (!live) return item.hide();
    const shown = meters(live);
    item.name = live.name;
    item.text = shown.map((m) => `${m.word} $(ring-${m.percent}) ${m.text}`).join("  ");
    item.tooltip = [...shown.map((m) => `${m.word} ${m.text} · ${m.about}`), "Switch profile"].join("\n");
    item.show();
  };
  await look();
  const timer = setInterval(look, EVERY);
  context.subscriptions.push({ dispose: () => clearInterval(timer) });

  // Switching changes the profile every running session uses, the user's own included, so a test desk does not.
  const ask = async (args: string[]) => {
    if (context.extensionMode === desk.ExtensionMode.Test) return void desk.window.showErrorMessage("seat is read-only on a test desk.");
    await seat(args).catch((error: Error) => desk.window.showErrorMessage(error.message));
    await look();
  };
  const toggle = () => (now?.auto === null ? desk.window.showErrorMessage("This seat does not switch on its own.") : ask(["auto", now?.auto ? "off" : "on"]));

  context.subscriptions.push(
    desk.commands.registerCommand("seat.switchProfile", async () => {
      await look();
      if (!now) return desk.window.showErrorMessage("seat did not answer.");
      const profiles = now.profiles.map((p) => ({ label: p.name, description: meters(p).map((m) => `${m.word} ${m.text}`).join(" · "), picked: p.active, profile: p }));
      const auto = now.auto === null ? [] : [
        { label: "Auto switch", kind: desk.QuickPickItemKind.Separator },
        { label: now.auto ? "Turn auto switch off" : "Turn auto switch on", description: "seat picks another profile when one is full" },
      ];
      const pick = await desk.window.showQuickPick<desk.QuickPickItem & { profile?: Profile }>([...profiles, ...auto], { placeHolder: "Switch profile…" });
      if (!pick) return;
      if (!pick.profile) await toggle();
      else if (!pick.profile.active) await ask(["switch", pick.profile.name]);
    }),
    desk.commands.registerCommand("seat.toggleAutoSwitch", async () => {
      await look();
      await toggle();
    }),
  );
}
