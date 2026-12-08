import { useEffect, useRef, useState } from "react";
import { getHealth } from "../lib/api.js";
import { load } from "../lib/conversations.js";
import { useReducedMotion } from "../lib/motion.js";
import Logo from "./Logo.jsx";
import { MoonIcon, SunIcon } from "./Icons.jsx";
import ExampleChat from "./landing/ExampleChat.jsx";
import Features from "./landing/Features.jsx";
import Steps from "./landing/Steps.jsx";
import "../landing.css";

const REPO = "https://github.com/anuragverse/chatrieval";

/* The headline cycles through what you can ask. */
const SUBJECTS = ["documents", "PDFs", "websites", "notes"];

const FORMATS = [
  [".pdf", "PDF"],
  [".docx", "Word"],
  [".md", "Markdown"],
  [".txt", "Plain text"],
  ["https://", "Web pages"],
  ["/docs/…", "Whole websites"],
];

const FAQ = [
  ["What can I add?", "PDF, Word (.docx), plain text and Markdown files, public web pages, or up to 20 linked pages from one website."],
  ["Do I need an account?", "No. Open the chat and add a source. Your conversations are saved in this browser."],
  ["Are there limits?", "By default: 5 files per upload, 20 MB per file, 10 documents per chat and 300 PDF pages in total."],
  ["How long are my documents kept?", "They are held in the server’s memory and expire after 60 minutes without activity, or sooner if the server restarts. Add them again to continue."],
  ["Where does my text go?", "Your questions and the passages that match them are sent to Groq, which writes the answer. Chat history stays in your browser."],
  ["Can the answers be wrong?", "Yes. That is why answers carry citations: open one and read the original passage before you rely on it."],
];

function Headline() {
  const reduced = useReducedMotion();
  const [index, setIndex] = useState(0);

  useEffect(() => {
    if (reduced) return undefined;
    const timer = setInterval(() => setIndex((i) => (i + 1) % SUBJECTS.length), 2800);
    return () => clearInterval(timer);
  }, [reduced]);

  const subject = SUBJECTS[reduced ? 0 : index];
  return (
    <h1 aria-label="Ask your documents. See the answers.">
      <span aria-hidden="true">
        Ask your{" "}
        <span className="swap">
          <span key={subject}>{subject}.</span>
        </span>
      </span>
      <span aria-hidden="true" className="line">See the answers.</span>
    </h1>
  );
}

function Formats({ copy }) {
  return (
    <ul aria-hidden={copy || undefined} className={copy ? "copy" : undefined}>
      {FORMATS.map(([tag, name]) => (
        <li key={tag}>
          <code>{tag}</code>
          {name}
        </li>
      ))}
    </ul>
  );
}

export default function Landing({ theme, onToggleTheme }) {
  const features = useRef(null);
  const steps = useRef(null);
  const example = useRef(null);
  const faq = useRef(null);
  const reduced = useReducedMotion();
  const [scrolled, setScrolled] = useState(false);
  const returning = load().length > 0;

  /* Wakes a sleeping server while the visitor is still reading. */
  useEffect(() => {
    getHealth().catch(() => {});
  }, []);

  const go = (ref) => () =>
    ref.current.scrollIntoView({ behavior: reduced ? "auto" : "smooth" });

  const startLabel = returning ? "Continue chatting" : "Start chatting";

  return (
    <div className="landing" onScroll={(e) => setScrolled(e.currentTarget.scrollTop > 40)}>
      <header className={`landing-nav ${scrolled ? "solid" : ""}`}>
        <div className="nav-inner">
          <div className="landing-brand">
            <Logo className="brand-mark" />
            <span className="brand-name">Chatrieval</span>
          </div>
          <nav aria-label="On this page">
            <button type="button" onClick={go(features)}>Features</button>
            <button type="button" onClick={go(steps)}>How it works</button>
            <button type="button" onClick={go(faq)}>FAQ</button>
          </nav>
          <div className="nav-end">
            <button
              type="button"
              className="nav-theme"
              onClick={onToggleTheme}
              aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} mode`}
            >
              {theme === "dark" ? <SunIcon /> : <MoonIcon />}
            </button>
            <a className="nav-cta" href="#chat">Open chat</a>
          </div>
        </div>
      </header>

      <main>
        <section className="hero">
          <div className="hero-copy">
            <Headline />
            <p>
              Chatrieval reads your files and websites, then answers your questions
              with citations you can check against the original text.
            </p>
            <div className="hero-actions">
              <a className="cta" href="#chat">{startLabel}</a>
              <button type="button" className="glass" onClick={go(example)}>See an example</button>
            </div>
          </div>
        </section>

        <section className="intro">
          <p className="intro-lead">
            Add a few files or a website address, ask in plain words, and open any
            citation to read the passage behind it.
          </p>
          <ul className="chips">
            <li>Hybrid search</li>
            <li>Cited answers</li>
            <li>Website import</li>
            <li>Follow-up questions</li>
          </ul>
          <div className="intro-foot">
            <span>No sign-up needed. Your chat history stays in your browser.</span>
            <a className="intro-open" href="#chat">Add your first source</a>
          </div>
        </section>

        <section className="formats">
          <h2>Bring what you already have</h2>
          <div className="marquee">
            <div className="marquee-track">
              <Formats />
              <Formats copy />
            </div>
          </div>
        </section>

        <Features ref={features} />
        <Steps ref={steps} />
        <ExampleChat ref={example} />

        <section className="block faq" ref={faq}>
          <div>
            <h2>Questions people ask</h2>
            <p>What Chatrieval reads, what it keeps and where its limits are.</p>
          </div>
          <div className="faq-list">
            {FAQ.map(([question, answer]) => (
              <details key={question} name="faq">
                <summary>{question}</summary>
                <p>{answer}</p>
              </details>
            ))}
          </div>
        </section>

        <section className="landing-final">
          <h2>Ready when your documents are.</h2>
          <p>Add a source and ask your first question.</p>
          <a className="cta" href="#chat">{startLabel}</a>
        </section>
      </main>

      <footer className="landing-footer">
        <div className="footer-columns">
          <div className="footer-about">
            <div className="landing-brand">
              <Logo className="brand-mark" />
              <span className="brand-name">Chatrieval</span>
            </div>
            <p>Question your documents and check every answer against its source.</p>
          </div>
          <div>
            <h3>Product</h3>
            <a href="#chat">Open chat</a>
            <button type="button" onClick={go(example)}>Read the example</button>
          </div>
          <div>
            <h3>Project</h3>
            <a href={REPO} target="_blank" rel="noreferrer noopener">Source code</a>
            <a href={`${REPO}/issues`} target="_blank" rel="noreferrer noopener">Report a problem</a>
          </div>
          <div>
            <h3>Built with</h3>
            <span>React and Vite</span>
            <span>FastAPI and FAISS</span>
            <span>Groq</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
