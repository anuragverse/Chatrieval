/* Conversation history lives in this browser's localStorage. */

const KEY = "chatrieval-conversations";
export const MAX_CONVERSATIONS = 30;

export function newId() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function createConversation() {
  return {
    id: newId(),
    title: "New conversation",
    updatedAt: Date.now(),
    sessionId: null,
    documents: [],
    excluded: [],
    messages: [],
    expired: false,
  };
}

export const isEmpty = (c) => !c.messages.length && !c.documents.length;

export function titleFrom(text) {
  const clean = text.replace(/\s+/g, " ").trim();
  return clean.length > 48 ? `${clean.slice(0, 47)}…` : clean;
}

/* Short age label for the sidebar: "now", "4m", "1h", "2d", "3w". */
export function timeAgo(then, now = Date.now()) {
  const minutes = Math.floor(Math.max(0, now - then) / 60000);
  if (minutes < 1) return "now";
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h`;
  const days = Math.floor(hours / 24);
  return days < 7 ? `${days}d` : `${Math.floor(days / 7)}w`;
}

export const ANSWER_LENGTHS = ["concise", "balanced", "detailed"];
const LENGTH_KEY = "chatrieval-answer-length";

/* How long answers should be; one setting for every conversation. */
export function loadLength(storage = globalThis.localStorage) {
  try {
    const saved = storage.getItem(LENGTH_KEY);
    return ANSWER_LENGTHS.includes(saved) ? saved : "balanced";
  } catch {
    return "balanced";
  }
}

export function saveLength(value, storage = globalThis.localStorage) {
  try {
    storage.setItem(LENGTH_KEY, value);
  } catch {
    /* private mode */
  }
}

/* What a website source holds, for the sidebar. */
export function siteSummary({ web_pages: pages, truncated }) {
  if (!pages) return "";
  const read = `${pages} ${pages === 1 ? "page" : "pages"} read`;
  return truncated ? `${read}, site has more` : read;
}

/* Sidebar search looks at titles, source names and what was said. */
export function matches(conversation, query) {
  const needle = query.trim().toLowerCase();
  if (!needle) return true;
  return [
    conversation.title,
    ...conversation.documents.map((d) => d.name),
    ...conversation.messages.map((m) => m.content),
  ].some((text) => text?.toLowerCase().includes(needle));
}

export function load(storage = globalThis.localStorage) {
  try {
    const saved = JSON.parse(storage.getItem(KEY));
    if (!Array.isArray(saved)) return [];
    // An answer that was still streaming when the page closed is now stopped.
    return saved.map((c) => ({
      ...c,
      messages: c.messages.map((m) =>
        m.pending ? { ...m, pending: false, stopped: true } : m
      ),
    }));
  } catch {
    return [];
  }
}

/* Drops the oldest conversations until the rest fit in the storage quota. */
export function save(list, storage = globalThis.localStorage) {
  let keep = list
    .filter((c) => !isEmpty(c))
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, MAX_CONVERSATIONS);
  while (true) {
    try {
      storage.setItem(KEY, JSON.stringify(keep));
      return;
    } catch {
      if (!keep.length) return;
      keep = keep.slice(0, -1);
    }
  }
}

export function toMarkdown(conversation) {
  const lines = [`# ${conversation.title}`, ""];
  for (const m of conversation.messages) {
    if (!m.content) continue;
    lines.push(`## ${m.role === "user" ? "You" : "Chatrieval"}`, "", m.content, "");
    if (m.sources?.length) {
      lines.push(
        "Sources:",
        ...m.sources.map(
          (s) => `- [${s.n}] ${s.source}${s.page ? `, page ${s.page}` : ""}`
        ),
        ""
      );
    }
  }
  return lines.join("\n");
}
