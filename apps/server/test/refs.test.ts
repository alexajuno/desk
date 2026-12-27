import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { TestRepo } from "./repo.ts";

const r = new TestRepo(), home = r.root;
Object.assign(process.env, { HOME: home, DESK_DATA: join(home, "data"), DESK_ENV: "", DESK_CONNECT: "0", XDG_RUNTIME_DIR: home, PORT: "8790" });
delete process.env.INVOCATION_ID;

function repo(name: string, files: string[]) {
  const top = join(home, "projects", name);
  mkdirSync(top, { recursive: true });
  r.in(top, "init", "-q", "-b", "main");
  r.in(top, "config", "user.name", "t");
  r.in(top, "config", "user.email", "t@example.com");
  for (const path of files) r.write(path, "x\n", top);
  return top;
}

const atlas = repo("atlas", [
  "apps/web/src/sessions/Dock.tsx", "apps/web/src/sessions/ComposerInput.tsx", "components/popups/reader.ts",
  "node_modules/dep/Dock.tsx", ".github/ci.yml", ...Array.from({ length: 20 }, (_, n) => `ports/dock-${n}.ts`),
]);
r.commit("start", { ".gitignore": "secret.log\n" }, atlas);
r.write("secret.log", "x\n", atlas);
r.git("-C", atlas, "worktree", "add", "-q", join(atlas, ".claude", "worktrees", "side"), "-b", "side");
const side = join(atlas, ".claude", "worktrees", "side");
r.write("apps/SideOnly.tsx", "x\n", side);
repo("prism", ["src/Row.tsx"]);
repo("doc-kit", ["index.ts"]);
const site = repo("storefront", ["README.md", "pages/about.md"]);
for (let n = 0; n < 20; n++) repo(`group/r${n}`, ["README.md"]);
for (const path of [".cache/Hidden.tsx", "node_modules/Hidden.tsx", "Documents/inside", "notes/trips/2026/plan.md", "notes/a/b/c/toodeep.md", "work/tool"])
  r.write(path.includes(".") ? path : `${path}/.keep`, "x\n", home);

const db = await import("../src/db.ts"), chats = await import("../src/chats.ts"), inbox = await import("../src/inbox.ts"), store = await import("../src/issues.ts");
await db.open();
await chats.readIn();
await inbox.load();
const issue = store.blank(await store.newSlug("Tool"), "Tool");
await store.save(Object.assign(issue, { folder: "~/work/tool" }));
const app = await (await import("../src/app.ts")).create();
await app.ready();
after(async () => {
  await app.close();
  await db.close();
  r.drop();
});

async function chatIn(folder?: string) {
  const chat = await chats.newChat();
  if (folder) await chats.startIn(chat, folder);
  return chat.session;
}
const atHome = await chatIn(), atSite = await chatIn(site), atSide = await chatIn(side);

const get = async <T>(id: string, route: string, q: string) =>
  (await app.inject({ url: `/api/live/${id}/${route}?q=${encodeURIComponent(q)}`, headers: { host: "127.0.0.1:8790" } })).json() as T;
const refs = (q: string, id = atHome) => get<{ path: string; project: boolean }[]>(id, "refs", q);
const paths = async (q: string, id = atHome) => (await refs(q, id)).map((row) => row.path);

test("an empty word answers nothing", async () => {
  assert.deepEqual(await refs(""), []);
});

test("a chat in the home folder finds a file deep in any repo", async () => {
  assert.equal((await paths("Dock.tsx"))[0], "~/projects/atlas/apps/web/src/sessions/Dock.tsx");
  assert.equal((await paths("sessions"))[0], "~/projects/atlas/apps/web/src/sessions/");
});

test("a word with a slash matches across the project and the file inside it, from any chat", async () => {
  for (const id of [atHome, atSite]) {
    assert.equal((await paths("prism/Row", id))[0], "~/projects/prism/src/Row.tsx");
    assert.equal((await paths("atlas/Dock", id))[0], "~/projects/atlas/apps/web/src/sessions/Dock.tsx");
  }
  assert.equal((await paths("group/r7"))[0], "~/projects/group/r7/");
});

test("a match in the name comes before one scattered over the folders", async () => {
  const found = await paths("composer");
  assert.equal(found[0], "~/projects/atlas/apps/web/src/sessions/ComposerInput.tsx");
  assert.ok(found.indexOf("~/projects/atlas/components/popups/reader.ts") > 0);
});

test("project folders are flagged, and files never push them out", async () => {
  const found = await refs("dock");
  assert.equal(found.length, 15);
  assert.deepEqual(found.filter((row) => row.project), [{ path: "~/projects/doc-kit/", project: true }]);
  assert.deepEqual((await refs("tool"))[0], { path: "~/work/tool/", project: true });
  assert.deepEqual((await refs("atlas"))[0], { path: "~/projects/atlas/", project: true });
  assert.deepEqual((await refs("Documents"))[0], { path: "~/Documents/", project: false });
});

test("nothing ignored, cached, installed or in another worktree", async () => {
  assert.deepEqual(await paths("secret.log"), []);
  assert.deepEqual(await paths("Hidden"), []);
  assert.deepEqual(await paths("SideOnly"), []);
  for (const path of await paths("Dock.tsx")) assert.doesNotMatch(path, /node_modules|worktrees|\.cache/);
});

test("a chat that takes ignored files finds them in its own folder, and no dependencies", async () => {
  const loose = repo("loose", [".claude/settings.json", "kept.env", "vendor/lib/Far.php", "node_modules/dep/Far.js"]);
  r.write(".claude/settings.json", JSON.stringify({ respectGitignore: false }), loose);
  r.write(".gitignore", "kept.env\nvendor\nnode_modules\n", loose);
  const atLoose = await chatIn(loose);
  assert.equal((await paths("kept.env", atLoose))[0], "~/projects/loose/kept.env");
  assert.deepEqual(await paths("kept.env"), []);
  assert.deepEqual(await paths("Far", atLoose), []);
});

test("a chat in a worktree finds its own files, ahead of the main checkout's", async () => {
  assert.equal((await paths("SideOnly", atSide))[0], "~/projects/atlas/.claude/worktrees/side/apps/SideOnly.tsx");
  assert.equal((await paths(".gitignore", atSide))[0], "~/projects/atlas/.claude/worktrees/side/.gitignore");
});

test("the chat's own folder comes first among equal matches", async () => {
  assert.equal((await paths("README", atSite))[0], "~/projects/storefront/README.md");
  assert.equal((await paths("readme", atSite))[0], "~/projects/storefront/README.md");
  assert.equal((await paths("about", await chatIn(join(site, "pages"))))[0], "~/projects/storefront/pages/about.md");
});

test("notes are searched a few folders deep", async () => {
  assert.equal((await paths("plan.md"))[0], "~/notes/trips/2026/plan.md");
  assert.deepEqual(await paths("toodeep"), []);
});

test("a whole path shows a hidden name once its dot is typed", async () => {
  assert.deepEqual(await get(atHome, "entries", "~/projects/atlas/.cl"), ["~/projects/atlas/.claude/"]);
  assert.ok(!(await get<string[]>(atHome, "entries", "~/projects/atlas/")).some((path) => path.includes("/.")));
});

test("a new file is found once the kept lists are read again", async (t) => {
  await refs("later", atSite);
  r.write("src/LaterHome.ts", "x\n", atlas);
  r.write("LaterOwn.ts", "x\n", site);
  assert.deepEqual(await paths("LaterHome"), []);
  const now = Date.now() + 31_000;
  t.mock.method(Date, "now", () => now);
  const wanted = [["LaterHome", atHome, "~/projects/atlas/src/LaterHome.ts"], ["LaterOwn", atSite, "~/projects/storefront/LaterOwn.ts"]];
  for (const [q, id, path] of wanted) {
    let found: string[] = [];
    for (let tries = 0; tries < 200 && !found.length; tries++, await sleep(10)) found = await paths(q, id);
    assert.equal(found[0], path);
  }
});
