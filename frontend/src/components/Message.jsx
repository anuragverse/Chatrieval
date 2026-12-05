import { useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import {
  CITE_PREFIX,
  citedNumbers,
  groupSources,
  normalizeCitations,
  remarkCitations,
} from "../lib/citations.js";
import Logo from "./Logo.jsx";

export default function Message({ message, canRetry, onRetry, onSource }) {
  const [copied, setCopied] = useState(false);
  const isUser = message.role === "user";
  const text = normalizeCitations(message.content || "");
  const sources = message.sources || [];
  const cited = citedNumbers(text);
  const shown = sources.some((s) => cited.has(s.n))
    ? sources.filter((s) => cited.has(s.n))
    : sources;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
    }
  };

  const components = {
    a: ({ href, children }) => {
      if (href?.startsWith(CITE_PREFIX)) {
        const source = sources.find((s) => s.n === Number(href.slice(CITE_PREFIX.length)));
        return (
          <button type="button" className="citation" onClick={() => onSource(source)} title={source?.source}>
            {children}
          </button>
        );
      }
      return (
        <a href={href} target="_blank" rel="noreferrer noopener">
          {children}
        </a>
      );
    },
    table: ({ children }) => (
      <div className="table-scroll">
        <table>{children}</table>
      </div>
    ),
    // Document text can steer the model, so never auto-load remote images.
    img: ({ alt }) => <span>{alt}</span>,
  };

  return (
    <div className={`message-row ${message.role}`}>
      {isUser ? (
        <div className="avatar">U</div>
      ) : (
        <Logo className="avatar" />
      )}
      <div className="message-content">
        <div className="message-label">{isUser ? "You" : "Chatrieval"}</div>

        {isUser ? (
          <div className="message-text plain">{message.content}</div>
        ) : (
          <div className="message-text">
            <ReactMarkdown
              remarkPlugins={[remarkGfm, [remarkCitations, { count: sources.length }]]}
              components={components}
              skipHtml
            >
              {text}
            </ReactMarkdown>
          </div>
        )}

        {message.pending && (
          <div className="progress-line" role="status">
            <span className="typing">
              <span />
              <span />
              <span />
            </span>
            {!message.content && <span>{message.stage || "Thinking"}</span>}
          </div>
        )}

        {message.error && <div className="message-error">{message.error}</div>}
        {message.stopped && <div className="message-note">Stopped</div>}

        {!isUser && !message.pending && shown.length > 0 && !message.error && (
          <div className="sources">
            <div className="sources-title">Sources</div>
            {groupSources(shown).map((group) => (
              <div className="source-row" key={group.key}>
                <button
                  type="button"
                  className="source-name"
                  onClick={() => onSource(group.passages)}
                  title={group.name}
                >
                  {group.label}
                </button>
                {group.pages.length > 0 && (
                  <span className="source-pages">
                    <span aria-hidden="true">p.</span>
                    {group.pages.map(({ page, passages }) => (
                      <button
                        type="button"
                        className="source-page"
                        key={page}
                        onClick={() => onSource(passages)}
                        aria-label={`${group.label}, page ${page}`}
                        title={`Page ${page}`}
                      >
                        {page}
                      </button>
                    ))}
                  </span>
                )}
              </div>
            ))}
          </div>
        )}

        {!isUser && !message.pending && (
          <div className="message-actions">
            {message.content && (
              <button type="button" onClick={copy}>
                {copied ? "Copied" : "Copy"}
              </button>
            )}
            {canRetry && (
              <button type="button" onClick={onRetry}>
                {message.error ? "Try again" : "Regenerate"}
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
