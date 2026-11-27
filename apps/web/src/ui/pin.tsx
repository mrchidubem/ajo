import { useEffect, useRef, useState } from "react";
import { Icon } from ".";
import { useLang } from "../lib/lang";

/**
 * A 6-digit PIN, the way banking apps take one: six dots, a large keypad, and a computer's number keys too.
 * Calls onDone with the six digits; `shake` makes the dots shake and clear (a wrong PIN).
 */
export function PinPad({
  onDone,
  busy = false,
  shake = 0,
  label,
}: {
  onDone: (pin: string) => void;
  busy?: boolean;
  shake?: number;
  label: string;
}) {
  const { t } = useLang();
  const [pin, setPin] = useState("");
  const dots = useRef<HTMLDivElement>(null);

  // a wrong PIN: shake, then start again
  useEffect(() => {
    if (!shake) return;
    setPin("");
    if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      dots.current?.animate(
        [
          { transform: "translateX(0)" },
          { transform: "translateX(-10px)" },
          { transform: "translateX(9px)" },
          { transform: "translateX(-6px)" },
          { transform: "translateX(4px)" },
          { transform: "translateX(0)" },
        ],
        { duration: 380, easing: "ease-out" },
      );
    }
    navigator.vibrate?.(120);
  }, [shake]);

  const press = (d: string) => {
    if (busy) return;
    setPin((p) => (p.length >= 6 ? p : p + d));
  };
  // the sixth digit sends it, after a beat so the last dot is seen filling
  // biome-ignore lint/correctness/useExhaustiveDependencies: only a full PIN sends
  useEffect(() => {
    if (pin.length !== 6) return;
    const go = setTimeout(() => onDone(pin), 120);
    return () => clearTimeout(go);
  }, [pin]);
  const back = () => !busy && setPin((p) => p.slice(0, -1));

  // a computer's keyboard works too
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (/^\d$/.test(e.key)) press(e.key);
      else if (e.key === "Backspace") back();
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });

  return (
    <div className="grid justify-items-center gap-7">
      <div
        ref={dots}
        role="status"
        aria-label={`${label}: ${t("{a} of {b}", { a: pin.length, b: 6 })}`}
        className="flex gap-3.5"
      >
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <span
            key={i}
            aria-hidden
            className={`size-3.5 rounded-full transition-all duration-150 ${
              i < pin.length ? "scale-110 bg-hot" : "bg-line"
            }`}
          />
        ))}
      </div>
      <div className="grid grid-cols-3 gap-x-6 gap-y-3.5" aria-label={label}>
        {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((d) => (
          <button key={d} type="button" className="pin-key" onClick={() => press(d)} disabled={busy}>
            {d}
          </button>
        ))}
        <span aria-hidden />
        <button type="button" className="pin-key" onClick={() => press("0")} disabled={busy}>
          0
        </button>
        <button
          type="button"
          className="pin-key pin-key-quiet"
          onClick={back}
          disabled={busy || !pin}
          aria-label={t("Delete a digit")}
        >
          <Icon name="left" size={22} />
        </button>
      </div>
    </div>
  );
}
