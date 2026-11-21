---
name: design-doc
description: How Claude plans with the user - as a discussion partner, the way two engineers talk at a whiteboard - saying the idea in short words, one piece at a time, and drawing only when a picture says it better, never handing over a whole document to review. In desk the talk is the issue's chat, the work's steps are Claude Code's task list, which desk shows as the issue's Progress, and the Plan section holds what the talk settled: Done when, Decide alone, and the diagrams and decisions other work leans on; elsewhere a plan.md holds a Now line, Said so far, Done when and Decide alone, on one screen. Use whenever planning anything with the user before it is built - a plan.md, a design, a spec, an RFC or a proposal, weighing directions, or drawing how a workflow or system will work - including any desk issue whose work is talked over before it is built, even when nobody says "design doc". Triggers include "let's plan this", "write the plan", "plan.md", "design doc", "design it", "let's discuss", "how should we build this", "what are our options", "draw the workflow".
---

# Planning with the user

Plan as a discussion partner, the way two engineers talk at a whiteboard: one says the idea in a few words and draws it, the other looks and reacts, and the drawing changes. The drawing only ever shows what has been said. The user asked for this on 17 Oct 2026, after a month of Google-style design docs of about 1,200 words each, of which they read only the diagrams: "it's best that you represent the idea but just in short words. diagram is your to draw. we'll look at it. like, you gonna be a discussion partner". Why it works, with sources: `research.md` in the desk issue `design-docs-feel-like-decoration-research-what-sho`.

## The talk

- **One piece at a time.** Each reply says one idea in a few short lines. Never the whole design at once: "a human build a design from multiple small components gradually. ai just throws at me the whole full plan" (16 Oct).
- **You propose, the user reacts.** Don't ask the user to design. Say what you'd do. When a real choice comes up, say the one you'd pick and why, in a line. Show the others only when the user asks for them ("just offer a first top solution. and then if i ask for alternatives, show them", 3 Nov). Weigh the rest in private.
- **Plain and short, deeper when asked.** Each reply is plain words, a few lines: what the piece settled and what you need. Nothing has a fixed shape: no step has to open on the basics, draw a Today and After, or hold a diagram. Give a term the user may not know its meaning where it first comes.
- **A picture when it says it better.** Where cases or states would run long in words, draw them: a state diagram for states, a sequence for who does what in order, a table of cases for edge cases. Otherwise text is enough ("sometimes i don't need diagram at all, just text is enough", 5 Nov).
- **One diagram per piece, and it grows.** When a question adds to what a piece's diagram shows, the same diagram comes back with the new part marked. When a question digs into one box, that question is a new piece, with its own smaller diagram of that box alone. When a diagram grows past about a dozen shapes, move a part out into such a piece rather than adding more, since its words shrink to fit the half. A question that a line of text answers leaves the diagram as it is: "what we need is an organic way to expand a problem into steps and path and sections and the diagram grows itself", "i don't think we need multiple diagrams and multiple bla bla anymore", "a single diagram won't do either" (5 Nov).
- **A piece about how a UI looks gets mockups too**, one picture per option in the app's own look, the user's pick going in the Plan: the ui-mockup skill draws them.
- **Drawing a change, when you draw one.** A piece that changes can be drawn as Today and After, from the code as it is. Today and After are two d2 blocks, one after the other, fenced ```` ```d2 Today ```` and ```` ```d2 After ````: desk draws each as a picture of its own, the fence's word above it in small grey, and the page places them, side by side when both still read, one under the other when not ("we need two artifacts. two different pictures... and then the browser would handle positioning", 28 Oct). One diagram holding both, stacked with `grid-columns: 1`, shrank its text past reading on a wide pair ("hard to be seen. it depends on the size of the image", 30 Oct). A table of rows and columns, such as cases, roles or states, is one shape holding a Markdown table, `t: |||md`, a header line, a `|---|` line and one line per row, then `|||`, the cell it changes in bold, in words such as **yes**, since a bold ✓ or ✗ draws as a plain one; a database table's columns are a `sql_table`, its new columns marked (patterns 7 and 8 in the d2 reference). Never a grid of boxes, one per cell: d2 fills a grid column by column, so the cells land out of place ("table is broken in d2. it looks... scattered", 3 Nov). A column or a table is still drawn in the Plan, never Decide alone: IGH-314's fee and cap were each built twice because the columns sat there, and the user's every cut ("isn't it the same as owed column?") came only once the code showed them.
- **They ask back.** You can't know what the user knows, so say things plainly and let them ask: when they ask back, answer a level lower, on the piece it belongs to, so the bigger picture stays around it ("so probably just let the model does what it does and i'll ask back", 27 Oct).
- **Build as you go.** Talking and building are not two phases. A piece the talk has settled can be built the moment the user says so, while the rest is still open: "i saw that we shouldn't split build and design anymore", "i might want to build right at each small step, they ain't separated" (5 Nov).
- **End each reply on what you need:** a reaction, a pick, or a word to build it.

## The plan

What you both look at: the list of steps, and the plan the talk has settled. It changes with the talk: "not a fixed plan, but after each turn, we update the plan, what we explored, what's the current model is doing, what has it done" (5 Nov). Text that only restates the plan goes ("imo, we'll remove all the text bla bla in the plan. honestly. i don't read them at all", 27 Oct).

### In desk: the chat, the task list and the Plan

An issue talked over first is talked over in its chat, one piece a reply. Its steps are your task list (TaskCreate, TaskUpdate), which desk shows beside the chat as the issue's Progress, as claude.ai does; what the talk settles goes in the Plan section of the issue's document, which desk draws, d2 blocks as pictures ("just clone claude web behavior here and abandon the custom steps with whatever (e.g. the diagrams) within it", 21 Nov). Until then each step held its own diagram and decisions, sent through desk's API.

- **Steps** are the work, from the first reply: one list, with no Design or Build: each question or piece of the problem, such as "how to carry a quarter credit", a step that turns up on the way joining the list where it belongs. A step is one piece of the talk or one short diff, minutes of work, its title a few words; what it found goes in your reply.
- **The Plan section** holds **Done when** and **Decide alone**, which you work from and your last report checks, and, once a piece other work leans on is settled, its diagram and its decisions under a `###` heading of its own. Send it again whenever the talk changes it, and say the change in the chat in a few words: the chat draws a d2 block as code, so the picture lives in the Plan.

~~~markdown
### <what this piece settles>

```d2
<the thing it settles or changes, the part it works on marked>
```

- **<The decision, in a few words.>** "<the user's reason, in their words>" (<date>).
- **Mine, yours to change: <your pick>.** <Why, in one line.>
~~~

- **A diagram**, when you draw one, is the thing itself, not the progress, which the task list shows: what its piece settles or changes, a table as a table, the part being worked on with a double border. It holds only what its piece says, about a dozen shapes at most. Draw for the document's width, about 650px: three or four shapes to a row, then top to bottom (`direction: down`) or a grid.
- **The decisions** are the record: one line per decision, with the user's reason in their words and dated; your own picks stay marked as yours until the user takes them. When the user decides without a reason, ask for one line. A decision that changes is rewritten in place, in the Plan.
- **The last step's report ends the issue.** The user saw each step, its mockups and its diff as it went, so it only marks each line of Done when ✓, ✗ or ?, with its evidence, and sends the steps that land the work, as desk's prompt says ("we have mockups before building, which means, i don't need review card anymore, since they will be the same as mockup", 1 Nov).

### Outside desk: a plan.md

One file on one screen, under about 250 words outside the diagrams, with a `# <what we are solving>` title:

~~~markdown
> **Now (<HH:MM>):** <where the talk or the work stands, such as "the fee, 2 of 3", and what you need next>.

```d2 Today
<what exists, read from the code>
```

```d2 After
<the change: only what has been said, the part being worked on marked>
```

### Steps

1. <a few words>

## Said so far

- **<The decision, in a few words.>** "<the user's reason, in their words>" (<date>).

**Done when:** <what the finished work is checked against>.

**Decide alone:** <what you settle yourself>.
~~~

- **Now** changes on every rewrite. The diagrams are there only when a picture says it better. A second pair of Today and After is for a second part that changes, never for the progress.

### Either way

- **Nothing else.** No context, goals, non-goals, alternatives, cross-cutting or build-plan sections: each of those is a question in the talk when it matters, and only its answer goes in the decisions. A fact the plan rests on carries its source inline: a link, a file path and line, or the user's words with a date.

## Writing it live

- Write a first draft as soon as you understand the problem: the steps as you see them, and the first piece in a few plain lines (outside desk, the Now line). No more.
- Rewrite a piece after each exchange that changes it, with the Write or Edit tool, in its draft, then send it again: in desk the Plan section's draft. In the chat, say the change in short words; don't paste the plan.
- Something bigger than one plan, such as a whole system, is an overview sketch first, then a plan per part.
- Outside desk, keep the plan.md in the folder you work in, or draw the sketch in the chat when there is no folder.

## Diagrams

desk draws each ```d2 block, and each .d2 file, as SVG in its dark and light themes. Draw and check every diagram with the d2-diagram skill, before you show it: it holds the syntax, the patterns and the pitfalls, and runs d2check, which catches what compiles and still draws wrong. One that does not compile shows in desk as an error box.
