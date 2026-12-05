import { useState } from "react";
import { timeAgo } from "../lib/conversations.js";
import { ChatIcon, CloseIcon, EditIcon } from "./Icons.jsx";

const SHOWN = 5;

export default function History({ items, activeId, query, onOpen, onRename, onDelete }) {
  const [editing, setEditing] = useState(null);
  const [all, setAll] = useState(false);
  const visible = query || all ? items : items.slice(0, SHOWN);

  const finishRename = (event) => {
    event.preventDefault();
    const title = new FormData(event.currentTarget).get("title").trim();
    if (title) onRename(editing, title);
    setEditing(null);
  };

  if (!items.length && !query) return null;

  return (
    <section className="nav-section" aria-label="Recent chats">
      <div className="section-head">
        <span>{query ? "Results" : "Recent"}</span>
        {!query && items.length > SHOWN ? (
          <button type="button" onClick={() => setAll((value) => !value)}>
            {all ? "Show less" : "View all"}
          </button>
        ) : (
          <span>{items.length}</span>
        )}
      </div>

      {!items.length && <div className="row muted-row">No chats match</div>}

      <ul className="history">
        {visible.map((c) => (
          <li key={c.id} className={`row ${c.id === activeId ? "current" : ""}`}>
            {editing === c.id ? (
              <form onSubmit={finishRename}>
                <input
                  name="title"
                  defaultValue={c.title}
                  autoFocus
                  maxLength={80}
                  aria-label="Conversation name"
                  onBlur={(e) => e.currentTarget.form.requestSubmit()}
                  onKeyDown={(e) => e.key === "Escape" && setEditing(null)}
                />
              </form>
            ) : (
              <>
                <ChatIcon />
                <button type="button" className="history-title row-title" onClick={() => onOpen(c.id)} title={c.title} aria-current={c.id === activeId ? "page" : undefined}>
                  {c.title}
                </button>
                <span className="row-meta">{timeAgo(c.updatedAt)}</span>
                <span className="row-actions">
                  <button type="button" className="icon-button" onClick={() => setEditing(c.id)} aria-label={`Rename ${c.title}`} title="Rename">
                    <EditIcon />
                  </button>
                  <button
                    type="button"
                    className="icon-button danger"
                    onClick={() => window.confirm(`Delete "${c.title}"?`) && onDelete(c.id)}
                    aria-label={`Delete ${c.title}`}
                    title="Delete"
                  >
                    <CloseIcon />
                  </button>
                </span>
              </>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
