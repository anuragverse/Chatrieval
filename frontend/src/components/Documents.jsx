import { siteSummary } from "../lib/conversations.js";
import { CloseIcon } from "./Icons.jsx";

/* The sources of the open conversation, one 32px row each. */
export default function Documents({ conversation, upload, busy, onToggle, onRemove }) {
  const { documents, excluded, expired } = conversation;

  const details = (d) =>
    [d.url || d.name, d.pages ? `${d.pages} page(s)` : null, siteSummary(d), `${d.chunk_count} passage(s)`]
      .filter(Boolean)
      .join(" · ");

  return (
    <section className="nav-section" aria-label="Sources">
      <div className="section-head">
        <span>Sources</span>
        <span>{documents.length || ""}</span>
      </div>

      <ul className={`documents ${expired ? "expired" : ""}`}>
        {documents.map((d) => (
          <li key={d.id} className="file-item">
            <div className="row">
              <input
                type="checkbox"
                checked={!excluded.includes(d.id)}
                disabled={expired}
                onChange={() => onToggle(d.id)}
                aria-label={`Search ${d.name}`}
              />
              <span className="row-title" title={details(d)}>{d.name}</span>
              <span className="row-meta">{d.type.toUpperCase()}</span>
              <span className="row-actions">
                <button type="button" className="icon-button danger" disabled={busy} onClick={() => onRemove(d.id)} aria-label={`Remove ${d.name}`} title="Remove">
                  <CloseIcon />
                </button>
              </span>
            </div>
            {d.web_pages > 0 && <small className="source-note">{siteSummary(d)}</small>}
            {d.skipped_pages?.length > 0 && (
              <small className="warning-text">{d.skipped_pages.length} scanned page(s) skipped</small>
            )}
          </li>
        ))}
      </ul>

      {upload && (
        <div className="row muted-row">
          <span className="spinner" aria-hidden="true" />
          <span className="row-title">Adding {upload.label}</span>
        </div>
      )}
      {!upload && documents.length === 0 && <div className="row muted-row">No sources yet</div>}

      {expired && documents.length > 0 && (
        <p className="warning-note">These expired on the server. Add them again to keep asking.</p>
      )}
    </section>
  );
}
