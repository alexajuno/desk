import * as stylex from "@stylexjs/stylex";
import { observable, runInAction } from "mobx";
import { observer } from "mobx-react-lite";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { media } from "luic/media.stylex";
import { MenuBox, MenuCap, MenuHeading, MenuList, MenuName, MenuRow } from "../ui/menu";
import { color, part, size } from "luic/tokens.stylex";

export interface Step { key: string; label: string; icon: ReactNode; run: () => unknown }
interface Chord { steps: Step[] }

const SHOWS_AFTER = 200;

const pending = observable.box<Chord | null>(null, { deep: false });

export const chordNow = () => pending.get();

export const startChord = (steps: Step[]) => runInAction(() => pending.set({ steps }));

export const endChord = () => runInAction(() => pending.set(null));

export const ChordHost = observer(function ChordHost() {
  const chord = pending.get();
  return chord && <ChordPanel chord={chord} />;
});

function ChordPanel({ chord }: { chord: Chord }) {
  const box = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState(false);
  const [at, setAt] = useState<string | null>(null);
  useEffect(() => {
    const timer = setTimeout(() => setShown(true), SHOWS_AFTER);
    const onDown = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) endChord(); };
    document.addEventListener("mousedown", onDown, true);
    return () => { clearTimeout(timer); document.removeEventListener("mousedown", onDown, true); };
  }, []);
  if (!shown) return null;
  return (
    <MenuBox ref={box} aria-label="Keys after G" xstyle={s.box} onMouseDown={(e) => e.preventDefault()}>
      <MenuList onMouseLeave={() => setAt(null)}>
        <MenuHeading>Go to</MenuHeading>
        {chord.steps.map((step) => (
          <MenuRow key={step.key} on={at === step.key} onMouseMove={() => setAt(step.key)} onClick={() => { endChord(); step.run(); }}>
            <MenuCap>{step.key}</MenuCap>
            <span {...stylex.props(s.icon)}>{step.icon}</span>
            <MenuName>{step.label}</MenuName>
          </MenuRow>
        ))}
      </MenuList>
    </MenuBox>
  );
}

const s = stylex.create({
  box: {
    position: "fixed",
    top: "auto",
    left: "auto",
    right: 16,
    bottom: { default: "calc(var(--status-bar-h) + 8px)", [media.phone]: `calc(${part["--floor"]} + 8px)` },
    zIndex: 41,
    width: 224,
  },
  icon: { flex: "none", display: "grid", width: size["--icon-md"], height: size["--icon-md"], color: color["--text-3"] },
});
