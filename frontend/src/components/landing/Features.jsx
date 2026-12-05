import { useState } from "react";

const LENGTHS = {
  Concise: "Up to 10 days carry over.",
  Balanced: "You can carry up to 10 days into next year, and must use them by 31 March.",
  Detailed: "Up to 10 unused days of annual leave carry into the following year. They must be taken by 31 March; any left after that date lapse.",
};

export default function Features({ ref }) {
  const [length, setLength] = useState("Balanced");

  return (
    <section className="features" ref={ref}>
      <div className="block">
        <h2>Built to show its working</h2>
        <div className="bento">
          <article className="tile wide">
            <h3>Two kinds of search at once</h3>
            <p>Meaning-based and keyword search run together, so both a rephrased idea and an exact product code can be found.</p>
            <div className="fusion" aria-hidden="true">
              <div><b>By meaning</b><span>“unused holiday” finds “leave carried forward”</span></div>
              <div><b>By keyword</b><span>“HR-204” finds “HR-204”</span></div>
              <strong>Best passages</strong>
            </div>
          </article>

          <article className="tile">
            <h3>Cited answers</h3>
            <p>Numbered citations open the exact text an answer was drawn from.</p>
            <div className="quoted" aria-hidden="true">
              Refunds are accepted within 30 days <i>1</i> with a receipt <i>2</i>.
            </div>
          </article>

          <article className="tile">
            <h3>Choose how much to read</h3>
            <p>Pick the answer length beside the question box. Try it:</p>
            <div className="segmented" role="group" aria-label="Example answer length">
              {Object.keys(LENGTHS).map((name) => (
                <button key={name} type="button" aria-pressed={name === length} onClick={() => setLength(name)}>
                  {name}
                </button>
              ))}
            </div>
            <div className="sample" aria-live="polite">{LENGTHS[length]}</div>
          </article>

          <article className="tile">
            <h3>Follow-up questions</h3>
            <p>The conversation carries on, so you don’t have to repeat yourself.</p>
            <div className="thread" aria-hidden="true">
              <span>How much leave carries over?</span>
              <span>And when does it expire?</span>
            </div>
          </article>

          <article className="tile">
            <h3>Your history, your copy</h3>
            <p>Conversations are saved in your browser. Search them, rename them, or export one as Markdown.</p>
            <div className="export" aria-hidden="true">leave-questions.md</div>
          </article>
        </div>
      </div>
    </section>
  );
}
