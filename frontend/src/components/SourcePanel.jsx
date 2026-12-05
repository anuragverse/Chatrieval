import { useEffect } from "react";

/* Shows one passage (from a citation) or several (from the source list). */
export default function SourcePanel({ source, onClose }) {
  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  // Reading order: by page, as the source list shows them.
  const passages = [source].flat().sort((a, b) => (a.page ?? 0) - (b.page ?? 0) || a.n - b.n);
  const [first] = passages;
  const several = passages.length > 1;
  const pages = [...new Set(passages.map((p) => p.page).filter(Boolean))];
  const numbers = passages.map((p) => p.n).sort((a, b) => a - b);
  const safeUrl = /^https?:\/\//i.test(first.url || "") ? first.url : null;

  return (
    <aside className="source-panel" role="dialog" aria-label="Source passage">
      <header>
        <div>
          <span className="eyebrow">
            {several ? `Passages ${numbers.join(", ")}` : `Passage ${first.n}`}
          </span>
          <h2>{first.source}</h2>
          <p>
            {pages.length === 0 && (several ? "Text passages" : "Text passage")}
            {pages.length > 0 && `${pages.length > 1 ? "Pages" : "Page"} ${pages.join(", ")}`}
            {!several && first.score != null && ` · similarity ${first.score.toFixed(2)}`}
          </p>
        </div>
        <button type="button" className="icon-button" onClick={onClose} aria-label="Close passage" autoFocus>
          ×
        </button>
      </header>
      {passages.map((p) => (
        <figure key={p.n}>
          {several && (
            <figcaption>
              [{p.n}]{p.page ? ` Page ${p.page}` : ""}
            </figcaption>
          )}
          <blockquote>{p.text}</blockquote>
        </figure>
      ))}
      {safeUrl && (
        <a href={safeUrl} target="_blank" rel="noreferrer noopener">
          Open original page ↗
        </a>
      )}
    </aside>
  );
}
