import { Row as PlainRow, RowTitle as PlainRowTitle, type RowProps as PlainRowProps } from "luic";
import type { ComponentProps } from "react";
import { join } from "./sx";

export { RowDate, Spacer } from "luic";

export type RowProps = Omit<PlainRowProps, "href"> & { to: string };

export function Row({ to, hook, ...rest }: RowProps) {
  return <PlainRow {...rest} href={to} hook={join("item", hook, rest.focus && "focus", rest.selected && "selected", rest.context && "context")} />;
}

export function RowTitle(props: Omit<ComponentProps<typeof PlainRowTitle>, "hook">) {
  return <PlainRowTitle {...props} hook="title" />;
}
