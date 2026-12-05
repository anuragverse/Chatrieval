import { useState } from "react";
import { groupSources } from "../../lib/citations.js";
import Logo from "../Logo.jsx";

const leave = (n, page, text) => ({ n, page, text, doc_id: "leave", source: "leave-policy.pdf" });
const travel = (n, page, text) => ({ n, page, text, doc_id: "travel", source: "travel-policy.pdf" });

/* Invented documents and answers, only to show what a reply looks like. */
const EXAMPLES = [
  {
    question: "How many days of leave can I carry forward?",
    answer: ["You can carry forward up to 10 days into the next year", 1, ". They have to be used before the end of March", 2, "."],
    sources: [
      leave(1, 4, "Up to ten unused days of annual leave may be carried into the following year."),
      leave(2, 5, "Carried-forward days that are not taken by 31 March lapse."),
    ],
  },
  {
    question: "What can I claim for work travel?",
    answer: ["Economy fares, standard hotel rooms and meals are covered for approved trips", 1, ". File claims with receipts within 30 days", 2, "."],
    sources: [
      travel(1, 2, "Economy fares, standard hotel rooms and meals are reimbursed when booked for approved work travel."),
      travel(2, 3, "Claims need receipts and must be filed within 30 days of return."),
    ],
  },
  {
    question: "Do I get leave for jury service?",
    answer: ["These documents don’t say anything about jury service, so I can’t answer that from them."],
    sources: [],
  },
];

export default function ExampleChat({ ref }) {
  const [index, setIndex] = useState(0);
  const [open, setOpen] = useState([]);
  const example = EXAMPLES[index];
  const shown = example.sources.filter((s) => open.includes(s.n));

  const ask = (i) => {
    setIndex(i);
    setOpen([]);
  };
  const show = (passages) => setOpen(passages.map((s) => s.n));

  return (
    <section className="block example" ref={ref}>
      <h2>Try an example</h2>
      <p className="block-note">Made-up policy documents with prepared answers. In the chat, answers come from your own sources.</p>

      <div className="window">
        <div className="asks" role="group" aria-label="Example questions">
          {EXAMPLES.map((item, i) => (
            <button key={item.question} type="button" aria-pressed={i === index} onClick={() => ask(i)}>
              {item.question}
            </button>
          ))}
        </div>

        <div className="reply" aria-live="polite">
          <div className="asked">{example.question}</div>
          <div className="answered">
            <Logo />
            <div>
              <p>
                {example.answer.map((part, i) =>
                  typeof part === "number" ? (
                    <button
                      key={i}
                      type="button"
                      className="cite"
                      aria-label={`Show passage ${part}`}
                      onClick={() => show(example.sources.filter((s) => s.n === part))}
                    >
                      {part}
                    </button>
                  ) : (
                    <span key={i}>{part}</span>
                  )
                )}
              </p>

              {groupSources(example.sources).map((group) => (
                <div className="source-row" key={group.key}>
                  <button type="button" className="source-name" onClick={() => show(group.passages)}>
                    {group.label}
                  </button>
                  <span className="source-pages">
                    <span>p.</span>
                    {group.pages.map(({ page, passages }) => (
                      <button key={page} type="button" className="source-page" aria-label={`Show page ${page}`} onClick={() => show(passages)}>
                        {page}
                      </button>
                    ))}
                  </span>
                </div>
              ))}

              {shown.map((s) => (
                <blockquote key={s.n}>
                  <b>[{s.n}] Page {s.page}</b>
                  {s.text}
                </blockquote>
              ))}
              {example.sources.length > 0 && shown.length === 0 && (
                <small>Select a number to read the passage.</small>
              )}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
