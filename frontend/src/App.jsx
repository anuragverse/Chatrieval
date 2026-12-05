import { useCallback, useEffect, useRef, useState } from "react";
import * as api from "./lib/api.js";
import * as store from "./lib/conversations.js";
import Backdrop from "./components/Backdrop.jsx";
import Composer from "./components/Composer.jsx";
import { SidebarIcon } from "./components/Icons.jsx";
import Message from "./components/Message.jsx";
import Sidebar from "./components/Sidebar.jsx";
import SourcePanel from "./components/SourcePanel.jsx";
import Welcome from "./components/Welcome.jsx";

const MAX_QUESTION = 2000;
const FILE_TYPES = /\.(pdf|docx|txt|md)$/i;
/* Only problems are shown; a healthy server needs no indicator. */
const STATUS = {
  starting: "Server starting",
  offline: "Server unreachable",
};

const ACCEPT = ".pdf,.docx,.txt,.md";
const SIDEBAR_KEY = "chatrieval-sidebar";
const isNarrow = () => window.matchMedia("(max-width: 760px)").matches;

function readCollapsed() {
  try {
    return localStorage.getItem(SIDEBAR_KEY) === "hidden";
  } catch {
    return false;
  }
}

function initialState() {
  const saved = store.load();
  const fresh = store.createConversation();
  return { list: [fresh, ...saved], activeId: saved[0]?.id ?? fresh.id };
}

export default function App({ theme, onToggleTheme }) {
  const [initial] = useState(initialState);
  const [conversations, setConversations] = useState(initial.list);
  const [activeId, setActiveId] = useState(initial.activeId);
  const [health, setHealth] = useState("checking");
  const [sitePages, setSitePages] = useState(0);
  const [length, setLength] = useState(() => store.loadLength());
  const [upload, setUpload] = useState(null);
  const [streamingId, setStreamingId] = useState(null);
  const [question, setQuestion] = useState("");
  const [error, setError] = useState("");
  const [source, setSource] = useState(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [atBottom, setAtBottom] = useState(true);
  const [collapsed, setCollapsed] = useState(readCollapsed);
  const [urlOpen, setUrlOpen] = useState(false);
  const [query, setQuery] = useState("");
  const fileRef = useRef(null);
  const searchRef = useRef(null);
  const urlRef = useRef(null);
  const abortRef = useRef(null);
  const scrollRef = useRef(null);
  const pinnedRef = useRef(true);

  const active = conversations.find((c) => c.id === activeId) ?? conversations[0];
  const selected = active.documents.filter((d) => !active.excluded.includes(d.id));
  const ready = Boolean(active.sessionId) && !active.expired && selected.length > 0;
  const streaming = streamingId !== null;

  /* Updates are keyed by id, so slow requests land in the right conversation. */
  const update = useCallback((id, change) => {
    setConversations((list) =>
      list.map((c) => (c.id === id ? { ...c, ...change(c), updatedAt: Date.now() } : c))
    );
  }, []);

  /* Like update, for changes that should not make a chat look newer. */
  const amend = useCallback((id, change) => {
    setConversations((list) => list.map((c) => (c.id === id ? { ...c, ...change(c) } : c)));
  }, []);

  const showSidebar = useCallback(() => {
    if (isNarrow()) setMenuOpen(true);
    else setCollapsed(false);
  }, []);

  const hideSidebar = () => {
    if (isNarrow()) setMenuOpen(false);
    else setCollapsed(true);
  };

  /* Waits until the sidebar is on screen before moving focus into it. */
  const focusSoon = (ref) => setTimeout(() => ref.current?.focus(), 60);

  const openUrlForm = () => {
    showSidebar();
    setUrlOpen(true);
    focusSoon(urlRef);
  };

  useEffect(() => {
    try {
      localStorage.setItem(SIDEBAR_KEY, collapsed ? "hidden" : "shown");
    } catch {
      /* private mode */
    }
  }, [collapsed]);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key.toLowerCase() !== "k" || !(e.ctrlKey || e.metaKey)) return;
      if (window.location.hash !== "#chat") return;
      e.preventDefault();
      showSidebar();
      focusSoon(searchRef);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [showSidebar]);

  useEffect(() => {
    const timer = setTimeout(() => store.save(conversations), 300);
    return () => clearTimeout(timer);
  }, [conversations]);

  useEffect(() => {
    const flush = () => store.save(conversations);
    window.addEventListener("pagehide", flush);
    return () => window.removeEventListener("pagehide", flush);
  }, [conversations]);

  useEffect(() => {
    let timer;
    let stopped = false;
    const check = async () => {
      let next = "offline";
      try {
        const info = await api.getHealth();
        next = info.status === "ok" ? "online" : "starting";
        if (!stopped) setSitePages(info.limits?.site_pages ?? 0);
      } catch {
        /* offline */
      }
      if (stopped) return;
      setHealth(next);
      timer = setTimeout(check, next === "online" ? 60000 : 5000);
    };
    check();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, []);

  useEffect(() => store.saveLength(length), [length]);

  /* Server sessions expire, so check a saved one when it is opened. */
  useEffect(() => {
    const { id, sessionId } = active;
    if (!sessionId) return;
    api
      .getSession(sessionId)
      .then((data) => amend(id, () => ({ documents: data.documents, expired: false })))
      .catch((e) => e.status === 404 && amend(id, () => ({ expired: true })));
    // Only when switching conversations.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeId]);

  useEffect(() => {
    const box = scrollRef.current;
    if (box && pinnedRef.current) box.scrollTop = box.scrollHeight;
  }, [active.messages]);

  const onScroll = () => {
    const box = scrollRef.current;
    const near = box.scrollHeight - box.scrollTop - box.clientHeight < 80;
    pinnedRef.current = near;
    setAtBottom(near);
  };

  const scrollToEnd = () => {
    pinnedRef.current = true;
    scrollRef.current.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  };

  const closeSource = useCallback(() => setSource(null), []);

  /* ---------------- documents ---------------- */

  const addSources = async (label, send, note) => {
    const id = active.id;
    const sessionId = active.expired ? null : active.sessionId;
    setError("");
    setUpload({ label, progress: null, note });
    update(id, () => ({ failures: [] }));
    try {
      const data = await send(sessionId, (progress) => setUpload({ label, progress, note }));
      const failures = data.results.filter((r) => r.status === "failed");
      const first = data.documents[0]?.name;
      update(id, (c) => ({
        sessionId: data.session_id,
        documents: data.documents,
        excluded: data.session_id === c.sessionId ? c.excluded : [],
        expired: false,
        failures,
        title: c.title === "New conversation" && first ? store.titleFrom(first) : c.title,
      }));
      return failures.length === 0;
    } catch (e) {
      setError(e.message);
      return false;
    } finally {
      setUpload(null);
    }
  };

  const onFiles = (fileList) => {
    const files = Array.from(fileList);
    if (!files.length) return;
    const usable = files.filter((f) => FILE_TYPES.test(f.name));
    if (usable.length !== files.length) {
      setError("Only PDF, DOCX, TXT and MD files are supported.");
      return;
    }
    const label = usable.length === 1 ? usable[0].name : `${usable.length} files`;
    addSources(label, (sessionId, onProgress) => api.uploadFiles(usable, sessionId, onProgress));
  };

  const onUrl = (url, crawl) =>
    addSources(
      url,
      (sessionId) => api.addUrl(url, sessionId, crawl),
      crawl ? `Reading up to ${sitePages} pages. This can take a minute…` : undefined
    );

  const onRemove = async (docId) => {
    const { id, sessionId, expired } = active;
    const drop = () =>
      update(id, (c) => ({
        documents: c.documents.filter((d) => d.id !== docId),
        excluded: c.excluded.filter((x) => x !== docId),
      }));
    if (expired) return drop();
    try {
      await api.deleteDocument(sessionId, docId);
      drop();
    } catch (e) {
      if (e.status === 404) update(id, () => ({ expired: true }));
      setError(e.message);
    }
  };

  const onToggle = (docId) =>
    amend(active.id, (c) => ({
      excluded: c.excluded.includes(docId)
        ? c.excluded.filter((x) => x !== docId)
        : [...c.excluded, docId],
    }));

  /* ---------------- chat ---------------- */

  const ask = async (text, base = active.messages) => {
    if (!ready || streaming) return;
    const id = active.id;
    const replyId = store.newId();
    const history = base
      .filter((m) => m.content && !m.error)
      .slice(-6)
      .map(({ role, content }) => ({ role, content: content.slice(0, 20000) }));

    setQuestion("");
    setError("");
    pinnedRef.current = true;
    update(id, (c) => ({
      title: base.length === 0 ? store.titleFrom(text) : c.title,
      messages: [
        ...base,
        { id: store.newId(), role: "user", content: text },
        { id: replyId, role: "assistant", content: "", sources: [], pending: true },
      ],
    }));

    const patch = (change) =>
      update(id, (c) => ({
        messages: c.messages.map((m) => (m.id === replyId ? { ...m, ...change(m) } : m)),
      }));

    const controller = new AbortController();
    abortRef.current = controller;
    setStreamingId(id);
    try {
      await api.streamChat(
        {
          session_id: active.sessionId,
          question: text,
          history,
          document_ids: selected.map((d) => d.id),
          answer_length: length,
        },
        {
          signal: controller.signal,
          onEvent: (event, data) => {
            if (event === "status") patch(() => ({ stage: data.stage }));
            if (event === "sources") patch(() => ({ sources: data.sources }));
            if (event === "token") patch((m) => ({ content: m.content + data.text }));
          },
        }
      );
      patch(() => ({ pending: false }));
    } catch (e) {
      if (e.name === "AbortError") patch(() => ({ pending: false, stopped: true }));
      else {
        patch(() => ({ pending: false, error: e.message }));
        if (e.status === 404) update(id, () => ({ expired: true }));
      }
    } finally {
      setStreamingId(null);
    }
  };

  const retry = () => {
    const index = active.messages.findLastIndex((m) => m.role === "user");
    if (index >= 0) ask(active.messages[index].content, active.messages.slice(0, index));
  };

  const stop = () => abortRef.current?.abort();

  /* ---------------- conversations ---------------- */

  const openConversation = (id) => {
    setActiveId(id);
    setError("");
    setSource(null);
    setQuestion("");
    setMenuOpen(false);
    setUrlOpen(false);
    pinnedRef.current = true;
  };

  const newConversation = () => {
    const existing = conversations.find(store.isEmpty);
    if (existing) return openConversation(existing.id);
    const fresh = store.createConversation();
    setConversations((list) => [fresh, ...list]);
    openConversation(fresh.id);
  };

  const removeConversation = (id) => {
    const target = conversations.find((c) => c.id === id);
    if (streamingId === id) stop();
    if (target?.sessionId) api.deleteSession(target.sessionId).catch(() => {});
    const rest = conversations.filter((c) => c.id !== id);
    if (id !== activeId) return setConversations(rest);
    const fresh = store.createConversation();
    setConversations([fresh, ...rest]);
    openConversation(fresh.id);
  };

  const exportChat = () => {
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([store.toMarkdown(active)], { type: "text/markdown" }));
    link.download = "chatrieval-conversation.md";
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  };

  let placeholder = "Ask anything about your documents…";
  if (active.expired) placeholder = "Add your documents again to continue";
  else if (!active.sessionId) placeholder = "Add a document to start asking";
  else if (!selected.length) placeholder = "Select at least one source";

  const busy = upload !== null || streaming;
  const addFiles = () => !busy && fileRef.current?.click();
  const started = active.messages.length > 0;

  const menu = (
    <button
      type="button"
      className={`icon-button menu-button ${collapsed ? "needed" : ""}`}
      onClick={showSidebar}
      aria-label="Open menu"
      title="Show sidebar"
    >
      <SidebarIcon />
    </button>
  );

  const status = STATUS[health] && (
    <div className={`system-status ${health}`} title={STATUS[health]}>
      <span className="status-dot" />
      <span className="status-text">{STATUS[health]}</span>
    </div>
  );

  const composer = (
    <div className="ask">
      {error && (
        <div className="error-banner" role="alert">
          <span>{error}</span>
          <button type="button" className="icon-button" onClick={() => setError("")} aria-label="Dismiss">
            ×
          </button>
        </div>
      )}
      {upload && (
        <div className="upload-progress" role="status">
          <span title={upload.label}>{upload.label}</span>
          <small>
            {upload.progress !== null && upload.progress < 1
              ? `Uploading ${Math.round(upload.progress * 100)}%`
              : upload.note ?? "Reading and indexing…"}
          </small>
          <div className={`bar ${upload.progress === null ? "indeterminate" : ""}`}>
            <div style={{ width: `${(upload.progress ?? 0.4) * 100}%` }} />
          </div>
        </div>
      )}
      {upload === null && active.failures?.length > 0 && (
        <ul className="failures">
          {active.failures.map((f, i) => (
            <li key={i}>
              <strong>{f.name}</strong> {f.error}
            </li>
          ))}
        </ul>
      )}
      {active.expired && (
        <div className="expired-banner">
          Your documents expired on the server. Your chat history is safe; add the files again to continue.
        </div>
      )}
      <Composer
        value={question}
        onChange={setQuestion}
        onSend={ask}
        onStop={stop}
        streaming={streamingId === active.id}
        disabled={!ready || (streaming && streamingId !== active.id)}
        placeholder={placeholder}
        maxLength={MAX_QUESTION}
        length={length}
        onLength={setLength}
        busy={busy}
        sources={{ selected: selected.length, total: active.expired ? 0 : active.documents.length }}
        onAddFiles={addFiles}
        onAddUrl={openUrlForm}
        onShowSources={showSidebar}
      />
    </div>
  );

  return (
    <div className="app-shell">
      <Backdrop />
      <input
        ref={fileRef}
        type="file"
        accept={ACCEPT}
        multiple
        hidden
        onChange={(e) => {
          onFiles(e.target.files);
          e.target.value = "";
        }}
      />

      <Sidebar
        open={menuOpen}
        collapsed={collapsed}
        theme={theme}
        conversations={conversations}
        active={active}
        upload={upload}
        busy={busy}
        query={query}
        onQuery={setQuery}
        searchRef={searchRef}
        urlOpen={urlOpen}
        urlRef={urlRef}
        onToggleUrl={() => {
          setUrlOpen((value) => !value);
          if (!urlOpen) focusSoon(urlRef);
        }}
        onToggleTheme={onToggleTheme}
        onHide={hideSidebar}
        onClose={() => setMenuOpen(false)}
        onNew={newConversation}
        onOpen={openConversation}
        onRename={(id, title) => amend(id, () => ({ title }))}
        onDelete={removeConversation}
        onAddFiles={addFiles}
        onFiles={onFiles}
        onUrl={onUrl}
        sitePages={sitePages}
        onToggle={onToggle}
        onRemove={onRemove}
      />

      <main
        className={`main-panel ${started ? "chatting" : ""}`}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          if (!busy) onFiles(e.dataTransfer.files);
        }}
      >
        {!started ? (
          <Welcome
            key={active.id}
            ready={ready}
            sources={ready ? selected.length : 0}
            chats={conversations.filter((c) => !store.isEmpty(c)).length}
            onAsk={ask}
            menu={menu}
            status={status}
          >
            {composer}
          </Welcome>
        ) : (
          <>
            <header className="topbar">
              {menu}
              <h1>{active.title}</h1>
              {status}
              <button type="button" className="toolbar-button" onClick={exportChat}>
                Export
              </button>
            </header>

            <div className="scroll-area" ref={scrollRef} onScroll={onScroll}>
              <section className="chat-area">
                {active.messages.map((m, i) => (
                  <Message
                    key={m.id ?? i}
                    message={m}
                    canRetry={i === active.messages.length - 1 && ready && !streaming}
                    onRetry={retry}
                    onSource={setSource}
                  />
                ))}
              </section>
            </div>

            <div className="dock">
              {!atBottom && (
                <button type="button" className="jump" onClick={scrollToEnd} aria-label="Jump to latest">
                  ↓
                </button>
              )}
              {composer}
              <div className="composer-note">
                Enter to send · Shift+Enter for a new line · Check important answers against the sources
              </div>
            </div>
          </>
        )}
      </main>

      {source && <SourcePanel source={source} onClose={closeSource} />}
    </div>
  );
}
