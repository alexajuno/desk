import { Title as Plain } from "luic";
import type { ComponentProps } from "react";
import { ui } from "../store/ui";

export function Title(props: ComponentProps<typeof Plain>) {
  return <Plain {...props} onEditing={(on) => ui.setEditing(on)} />;
}
