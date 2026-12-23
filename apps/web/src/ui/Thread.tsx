import { Comment as PlainComment, Face as PlainFace } from "luic";
import type { ComponentProps, ReactNode } from "react";

export { CommentEdit, CommentSettled, CommentTools, CommentWhen, CommentWho, commentText, MoreButton, ResolveButton, ThreadCard, ThreadFoot } from "luic";

type By = "you" | "claude";

const NAME: Record<By, string> = { you: "You", claude: "Claude" };

export function Face({ by, children }: { by: By; children?: ReactNode }) {
  return <PlainFace name={NAME[by]} accent={by === "you"}>{children}</PlainFace>;
}

export function Comment({ by, ...rest }: Omit<ComponentProps<typeof PlainComment>, "by" | "mine"> & { by: By }) {
  return <PlainComment {...rest} by={NAME[by]} mine={by === "you"} />;
}
