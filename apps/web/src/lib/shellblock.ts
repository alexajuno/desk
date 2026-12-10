const LABELLED = new Set(["bash", "sh", "shell", "zsh", "fish", "console"]);

const BUILTINS = new Set([
  "cd", "export", "source", "alias", "unset", "exec", "eval", "pushd", "popd", "ulimit", "umask", "trap", "builtin", "declare", "readonly",
  "shopt", "history", "complete", "abbr", "functions", "set",
]);

const AMBIGUOUS = new Set([
  "file", "test", "time", "free", "last", "id", "command", "look", "link", "join", "paste", "split", "sort", "cut", "more", "less", "who", "at",
  "yes", "host", "top", "watch", "install", "import", "display", "convert", "make", "wait", "nice", "find", "cal", "date", "type", "read", "string",
  "jobs", "fg", "bg", "set", "history", "chat", "w", "column", "expand", "fold", "head", "tail", "tree", "script", "strings", "mail", "write",
  "patch", "diff", "touch", "kill", "ps", "env", "dir", "share", "page", "report", "update", "check", "build", "run", "test", "start", "stop",
]);

const FUNCTION_WORDS = new Set([
  "or", "and", "the", "is", "are", "to", "of", "in", "on", "for", "with", "that", "this", "it", "as", "by", "if", "then", "not", "you", "we",
  "from", "will", "can", "so", "but", "when", "while", "was", "were", "be", "has", "have", "does", "do",
]);

const DRAWING = /[←-⇿─-╿■-◿✀-➿]/;
const stripPrompt = (line: string) => line.replace(/^\$ /, "");
const isComment = (line: string) => /^\s*#(?!!)/.test(line);
const isAssignment = (word: string) => /^[A-Za-z_][A-Za-z0-9_]*=/.test(word);

function consoleCommands(text: string): string | null {
  const out: string[] = [];
  let more = false;
  for (const line of text.split("\n")) {
    if (line.startsWith("$ ")) {
      out.push(line.slice(2));
      more = line.endsWith("\\");
    } else if (more) {
      out.push(line);
      more = line.endsWith("\\");
    }
  }
  return out.length ? out.join("\n") : null;
}

function plausible(body: string, programs: ReadonlySet<string>): boolean {
  const lines = body.split("\n");
  if (lines.some((l) => DRAWING.test(l) || /^(@@ |\+\+\+ |--- [ab]\/|diff --git )/.test(l))) return false;
  const first = lines.find((l) => l.trim() && !isComment(l));
  if (first === undefined) return false;
  const words = stripPrompt(first.trim()).split(/\s+/);
  let at = 0;
  while (at < words.length && isAssignment(words[at])) at++;
  const word = words[at];
  if (word === undefined) return false;
  const rest = words.slice(at + 1);
  const path = /^(\.\/|~\/)\S+$/.test(word);
  if (path ? rest.length === 0 : !programs.has(word) && !BUILTINS.has(word)) return false;
  if (rest[0] === "=" || rest.some((w) => /^[A-Za-z][\w-]*:$/.test(w)) || FUNCTION_WORDS.has(rest[0] ?? "")) return false;
  if (AMBIGUOUS.has(word) && !rest.some((w) => /^(-|\/|~|\.\/)/.test(w) || /[A-Za-z]\.[A-Za-z]/.test(w) || w === "|")) return false;
  let continued = false;
  for (const line of lines) {
    if (!continued && /^https?:\/\/\S+$/.test(line.trim())) return false;
    continued = line.endsWith("\\");
  }
  return true;
}

export const shellOf = (label: string) => (label.toLowerCase() === "fish" ? "fish" : "bash");

const promptedBlock = (body: string) => {
  const first = body.split("\n").find((l) => l.trim() && !isComment(l));
  return first !== undefined && first.startsWith("$ ");
};

export function shellCommand(label: string, text: string, programs: ReadonlySet<string>): string | null {
  const body = text.replace(/\n+$/, "");
  if (!body.trim()) return null;
  const tag = label.toLowerCase();
  const prompted = promptedBlock(body);
  if (tag === "console") return consoleCommands(body);
  if (LABELLED.has(tag)) {
    if (!body.split("\n").some((l) => l.trim() && !isComment(l))) return null;
    return prompted ? consoleCommands(body) : body;
  }
  if (tag || !plausible(prompted ? consoleCommands(body) ?? "" : body, programs)) return null;
  return prompted ? consoleCommands(body) : body;
}
