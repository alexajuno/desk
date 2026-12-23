// What desk tells a chat's Claude, which is only data, what the user would otherwise paste: how Claude acts on it comes
// from the user's own CLAUDE.md, rules and skills, the desk skill's included. {name} is filled in by fill().

// An issue's chat's first message: the issue as its page shows it.
export const ON_ISSUE = "{title}\n{base}/issue/{id}\n\n{body}";

// Work one chat hands on to another issue's (chats.ts, handOn), which the chat shows only as who sent it
// (transcript.ts, PUSH). A chat it starts gets the issue after it.
export const HANDED = "<desk-push from=\"{who}\">\n{note}\n</desk-push>";

export const ACCOUNT_SWITCHED = "Claude Code runs on another account now, so the usage limit this chat waited on no longer holds it. desk ended the wait; the user stopped nothing. What the chat was doing is not finished, and goes on from where it stopped.";
export const SUBAGENTS_HELD = "Its subagents that still wait, on the old account, and read no message while they do: {subagents}. TaskStop on one, then SendMessage to it, starts it again on the new account with its work so far.";

// A thread's new messages, which wake the chat following it (wakes.ts), drawn as a card in the same way.
export const WAKE = "<desk-thread id=\"{id}\" wake=\"{wake}\">\n{count} in {kind}, which this chat follows. Its link in {where}: {link}.\nThis wake's verdict, now, later or noted, goes to desk as: curl -s http://127.0.0.1:{port}/api/wakes/{wake} --json '{\"verdict\": \"…\"}'\n\nThe new messages, oldest first:\n\n{thread}\n</desk-thread>";

// Approve ran the steps the session gave, and one failed (land.ts, runSteps).
export const STEPS_FAILED = "Approve ran the steps that land this issue's work, and one failed:\n\n{ran}";

// Python's str.format with named fields, as agents.py filled its prompts: {name} becomes the value, {{ and }} braces.
export function fill(template: string, values: Record<string, string>): string {
  return template.replace(/\{\{|\}\}|\{(\w+)\}/g, (m, name: string | undefined) => {
    if (m === "{{") return "{";
    if (m === "}}") return "}";
    if (!(name! in values)) throw new Error(`No value for {${name}}`);
    return values[name!];
  });
}
