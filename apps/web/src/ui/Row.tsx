import { GroupHead as PlainGroupHead, Row as PlainRow, RowIcon as PlainRowIcon, RowTitle as PlainRowTitle, TreeList as PlainTreeList, type RowProps as PlainRowProps } from "luic";
import type { ComponentProps, MouseEvent, ReactNode } from "react";
import { join } from "./sx";
import { groupTip } from "./tooltip";

export { RowDate, Spacer } from "luic";

export type RowProps = Omit<PlainRowProps, "href"> & { to: string };

export function Row({ to, hook, ...rest }: RowProps) {
  return <PlainRow {...rest} href={to} hook={join("item", hook, rest.focus && "focus", rest.selected && "selected", rest.context && "context")} />;
}

export function RowIcon({ field, blank, ...rest }: Omit<ComponentProps<typeof PlainRowIcon>, "hook" | "onClick"> & { field?: string; onClick?: (e: MouseEvent<HTMLSpanElement>) => void }) {
  return <PlainRowIcon {...rest} blank={blank} hook={join("icon", blank && "blank")} data-field={field} />;
}

export function RowTitle(props: Omit<ComponentProps<typeof PlainRowTitle>, "hook">) {
  return <PlainRowTitle {...props} hook="title" />;
}

export function TreeList(props: Omit<ComponentProps<typeof PlainTreeList>, "hook">) {
  return <PlainTreeList {...props} hook="tree" />;
}

export function GroupHead({ value, folded, toggle, icon, label, count, add }: {
  value: string; folded: boolean; toggle: (all: boolean, el: Element) => void; icon: ReactNode; label: ReactNode; count: number; add?: () => void;
}) {
  return (
    <PlainGroupHead hook={join("group", folded && "collapsed")} toggleHook="group-toggle" toggleTip={groupTip(folded)} data-group={value} folded={folded}
      toggle={(e) => toggle(e.altKey, e.currentTarget)} icon={icon} label={label} count={count} add={add} addLabel="New issue" />
  );
}
