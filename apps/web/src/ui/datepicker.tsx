import { DatePick, type DateOptions } from "luic";
import { openMenu } from "./menu";

export { DatePick, type DateKind as Kind, type DateOptions } from "luic";

export function datePicker(o: DateOptions) {
  openMenu({ anchor: o.anchor, onClose: o.onClose, className: "date-pick", items: () => [], render: () => <DatePick o={o} /> });
}
