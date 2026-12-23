import { FoldToggle as Plain } from "luic";

export { foldHead } from "luic";

export function FoldToggle() {
  return <Plain open hook="sec-toggle" />;
}
