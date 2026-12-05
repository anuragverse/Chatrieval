import { useEffect, useState } from "react";
import { useReducedMotion } from "../../lib/motion.js";

const STEPS = [
  {
    title: "Add your sources",
    text: "Drop in files, paste a web page link, or import a whole site.",
    scene: (
      <div className="scene-files">
        <span>handbook.pdf</span>
        <span>meeting-notes.md</span>
        <span>example.com/docs</span>
      </div>
    ),
  },
  {
    title: "Ask in plain words",
    text: "Question one source or several of them together.",
    scene: (
      <div className="scene-ask">
        <span>What changed since last year?</span>
        <b>↑</b>
      </div>
    ),
  },
  {
    title: "Check the evidence",
    text: "Open a citation and read the original passage.",
    scene: (
      <div className="scene-proof">
        <span>The notice period is now 60 days <i>1</i></span>
        <q>Either party may end the agreement with sixty days’ notice.</q>
      </div>
    ),
  },
];

export default function Steps({ ref }) {
  const reduced = useReducedMotion();
  const [active, setActive] = useState(0);
  const [held, setHeld] = useState(false);

  useEffect(() => {
    if (reduced || held) return undefined;
    const timer = setInterval(() => setActive((i) => (i + 1) % STEPS.length), 3200);
    return () => clearInterval(timer);
  }, [reduced, held]);

  return (
    <section className="block how" ref={ref}>
      <h2>How it works</h2>
      <ol onMouseEnter={() => setHeld(true)} onMouseLeave={() => setHeld(false)}>
        {STEPS.map((step, i) => (
          <li
            key={step.title}
            className={!reduced && i === active ? "active" : undefined}
            onMouseEnter={() => setActive(i)}
          >
            <div className="stage" aria-hidden="true">{step.scene}</div>
            <span className="number">{i + 1}</span>
            <h3>{step.title}</h3>
            <p>{step.text}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}
