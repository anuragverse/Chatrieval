import { useEffect, useRef, useState } from "react";

const STEPS = [
  ["Add", "Drop PDF, DOCX, TXT or Markdown files, or paste a web page link."],
  ["Retrieve", "Meaning and keyword search find the most relevant passages."],
  ["Ask", "Get a streamed answer with numbered citations you can open."],
];

/* A button for the bottom of the sidebar that opens the three steps.
   The panel sits outside the sidebar so the sidebar cannot clip it. */
export function useHowItWorks(hidden) {
  const [open, setOpen] = useState(false);
  const buttonRef = useRef(null);
  const panelRef = useRef(null);

  useEffect(() => setOpen(false), [hidden]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e) => e.key === "Escape" && setOpen(false);
    const onPress = (e) => {
      if (!panelRef.current.contains(e.target) && !buttonRef.current.contains(e.target)) setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPress);
    return () => {
      window.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPress);
    };
  }, [open]);

  const button = (
    <button
      ref={buttonRef}
      type="button"
      className="foot-button how-button"
      aria-expanded={open}
      aria-controls="how-steps"
      onClick={() => setOpen((value) => !value)}
    >
      How it works
    </button>
  );

  const panel = open && (
    <div ref={panelRef} id="how-steps" className="how-panel" role="dialog" aria-label="How it works">
      <ol>
        {STEPS.map(([title, text]) => (
          <li key={title}>
            <h3>{title}</h3>
            <p>{text}</p>
          </li>
        ))}
      </ol>
    </div>
  );

  return { button, panel };
}
