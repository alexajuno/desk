// What rein tells a chat's Claude, which is only data, what the user would otherwise paste: how Claude acts on it comes
// from the user's own CLAUDE.md, rules and skills, the rein skill's included. {name} is filled in by fill().

// What a script or another chat hands a chat, which it shows only as who sent it (transcript.ts, PUSH).
export const HANDED = "<rein-push from=\"{who}\">\n{note}\n</rein-push>";

export const ACCOUNT_SWITCHED = "Claude Code runs on another account now, so the usage limit this chat waited on no longer holds it. rein ended the wait; the user stopped nothing. What the chat was doing is not finished, and goes on from where it stopped.";
export const SUBAGENTS_HELD = "Its subagents that still wait, on the old account, and read no message while they do: {subagents}. TaskStop on one, then SendMessage to it, starts it again on the new account with its work so far.";

// Python's str.format with named fields, as rein's Python filled its prompts: {name} becomes the value, {{ and }} braces.
export function fill(template: string, values: Record<string, string>): string {
  return template.replace(/\{\{|\}\}|\{(\w+)\}/g, (m, name: string | undefined) => {
    if (m === "{{") return "{";
    if (m === "}}") return "}";
    if (!(name! in values)) throw new Error(`No value for {${name}}`);
    return values[name!];
  });
}
