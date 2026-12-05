import { useEffect, useState } from "react";
import { isEmpty, matches } from "../lib/conversations.js";
import Documents from "./Documents.jsx";
import History from "./History.jsx";
import Logo from "./Logo.jsx";
import { useHowItWorks } from "./HowItWorks.jsx";
import { FileAddIcon, GlobeIcon, MoonIcon, PlusIcon, SearchIcon, SidebarIcon, SunIcon } from "./Icons.jsx";

const IS_MAC = /Mac|iPhone|iPad/.test(globalThis.navigator?.platform ?? "");

function UrlForm({ busy, inputRef, sitePages, onUrl }) {
  const [url, setUrl] = useState("");
  const [wholeSite, setWholeSite] = useState(false);

  const submit = async (event) => {
    event.preventDefault();
    if (url.trim() && (await onUrl(url.trim(), wholeSite && sitePages > 0))) setUrl("");
  };

  return (
    <form className="url-form" onSubmit={submit}>
      <div className="url-line">
        <input ref={inputRef} type="url" placeholder="https://…" aria-label="Web page link" value={url} onChange={(e) => setUrl(e.target.value)} />
        <button type="submit" disabled={busy || !url.trim()}>Add</button>
      </div>
      {sitePages > 0 && (
        <label className="site-option" title={`Follows links on the same site and reads up to ${sitePages} pages`}>
          <input type="checkbox" checked={wholeSite} onChange={(e) => setWholeSite(e.target.checked)} />
          <span>Include linked pages (up to {sitePages})</span>
        </label>
      )}
    </form>
  );
}

export default function Sidebar({
  open,
  collapsed,
  theme,
  conversations,
  active,
  busy,
  upload,
  query,
  onQuery,
  searchRef,
  urlOpen,
  urlRef,
  onToggleUrl,
  onToggleTheme,
  onHide,
  onClose,
  onNew,
  onOpen,
  onRename,
  onDelete,
  onAddFiles,
  onFiles,
  onUrl,
  sitePages,
  onToggle,
  onRemove,
}) {
  const [dragging, setDragging] = useState(false);
  const [, setTick] = useState(0);

  /* Keeps the "4m", "1h" labels current. */
  useEffect(() => {
    const timer = setInterval(() => setTick((n) => n + 1), 60000);
    return () => clearInterval(timer);
  }, []);

  const history = conversations
    .filter((c) => !isEmpty(c) && matches(c, query))
    .sort((a, b) => b.updatedAt - a.updatedAt);

  const next = theme === "dark" ? "light" : "dark";
  const how = useHowItWorks(`${open}-${collapsed}`);

  return (
    <>
      {open && <div className="scrim" onClick={onClose} />}
      <aside
        className={`sidebar ${open ? "open" : ""} ${collapsed ? "collapsed" : ""} ${dragging ? "dragging" : ""}`}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget) && setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          if (!busy) onFiles(e.dataTransfer.files);
        }}
      >
        <div className="brand">
          <a className="brand-link" href="#" title="Back to the front page">
            <Logo className="brand-mark" />
            <span className="brand-name">Chatrieval</span>
          </a>
          <button type="button" className="icon-button" onClick={onHide} aria-label="Close menu" title="Hide sidebar">
            <SidebarIcon />
          </button>
        </div>

        <label className="search">
          <SearchIcon />
          <input
            ref={searchRef}
            type="search"
            placeholder="Search chats"
            aria-label="Search chats"
            value={query}
            onChange={(e) => onQuery(e.target.value)}
            onKeyDown={(e) => e.key === "Escape" && onQuery("")}
          />
          <kbd>{IS_MAC ? "⌘K" : "Ctrl K"}</kbd>
        </label>

        <nav className="nav">
          <button type="button" className={`row nav-item new-chat ${active.messages.length ? "" : "current"}`} onClick={onNew}>
            <PlusIcon />
            <span className="row-title">New chat</span>
          </button>
          <button type="button" className="row nav-item" onClick={onAddFiles} disabled={busy} title="PDF, DOCX, TXT or Markdown">
            <FileAddIcon />
            <span className="row-title">Add files</span>
          </button>
          <button type="button" className="row nav-item" onClick={onToggleUrl} aria-expanded={urlOpen}>
            <GlobeIcon />
            <span className="row-title">Add web page</span>
          </button>
          {urlOpen && <UrlForm key={active.id} busy={busy} inputRef={urlRef} sitePages={sitePages} onUrl={onUrl} />}
        </nav>

        <Documents conversation={active} upload={upload} busy={busy} onToggle={onToggle} onRemove={onRemove} />

        <History items={history} activeId={active.id} query={query.trim()} onOpen={onOpen} onRename={onRename} onDelete={onDelete} />

        <div className="side-foot">
          {how.button}
          <button type="button" className="foot-button theme-button" onClick={onToggleTheme} aria-label={`Switch to ${next} mode`} title={`Switch to ${next} mode`}>
            {theme === "dark" ? <MoonIcon /> : <SunIcon />}
          </button>
        </div>
      </aside>
      {how.panel}
    </>
  );
}
