import { FieldChip as Plain, type FieldChipProps } from "luic";
import { join } from "./sx";

export { DueChip, type DueAt, type Hue, LabelChip, LabelDot, Pill } from "luic";

export function FieldChip({ hook, ...rest }: FieldChipProps) {
  return <Plain {...rest} hook={join("field-chip", hook)} />;
}
