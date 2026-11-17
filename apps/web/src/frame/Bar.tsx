// The top bar over a page's content (base.html's header.bar): the page's crumb, and its tools on the right.
import type { ReactNode } from "react";

export function Bar({ crumb, tools, children }: { crumb?: ReactNode; tools?: ReactNode; children?: ReactNode }) {
  return (
    <header className="bar">
      {crumb}
      {children}
      <span className="right">{tools}</span>
    </header>
  );
}
