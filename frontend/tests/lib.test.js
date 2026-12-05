import test from "node:test";
import assert from "node:assert/strict";

import { parseEvents, errorText } from "../src/lib/api.js";
import {
  citedNumbers,
  groupSources,
  normalizeCitations,
  remarkCitations,
} from "../src/lib/citations.js";
import {
  createConversation,
  load,
  loadLength,
  matches,
  save,
  saveLength,
  siteSummary,
  timeAgo,
  toMarkdown,
} from "../src/lib/conversations.js";

test("parses complete events and keeps the partial one", () => {
  const { events, rest } = parseEvents('event: token\ndata: {"text":"a\\nb"}\n\nevent: do');
  assert.deepEqual(events, [{ event: "token", data: { text: "a\nb" } }]);
  assert.equal(rest, "event: do");
});

test("reads server error details", () => {
  assert.equal(errorText({ detail: "Nope" }, 400), "Nope");
  assert.match(errorText(null, 500), /HTTP 500/);
});

test("handles both citation styles", () => {
  assert.equal(normalizeCitations("x【2†L1-L4】"), "x[2]");
  assert.deepEqual([...citedNumbers("a [1][3] b 【2】")], [1, 3, 2]);
});

test("links citations in text but not in code or out of range", () => {
  const tree = { type: "root", children: [
    { type: "paragraph", children: [{ type: "text", value: "See [1] and [9]." }] },
    { type: "inlineCode", value: "a[1]" },
  ] };
  remarkCitations({ count: 2 })(tree);
  const parts = tree.children[0].children;
  assert.equal(parts[1].url, "#cite-1");
  assert.equal(parts.filter((p) => p.type === "link").length, 1);
  assert.equal(tree.children[1].value, "a[1]");
});

test("saving skips empty chats and survives a full quota", () => {
  const data = {};
  const storage = {
    getItem: (k) => data[k] ?? null,
    setItem: (k, v) => { if (v.length > 600) throw new Error("quota"); data[k] = v; },
  };
  const make = (n) => ({ ...createConversation(), title: `c${n}`, updatedAt: n,
    messages: [{ role: "user", content: "x".repeat(200) }] });
  save([createConversation(), make(1), make(2), make(3)], storage);
  assert.deepEqual(load(storage).map((c) => c.title), ["c3"]);
});

test("exports markdown with sources", () => {
  const text = toMarkdown({ title: "T", messages: [
    { role: "assistant", content: "Hi [1]", sources: [{ n: 1, source: "a.pdf", page: 2 }] },
  ] });
  assert.match(text, /- \[1\] a\.pdf, page 2/);
});

test("labels how old a chat is", () => {
  const now = 10_000_000_000;
  const ago = (ms) => timeAgo(now - ms, now);
  assert.equal(ago(5_000), "now");
  assert.equal(ago(4 * 60_000), "4m");
  assert.equal(ago(3_600_000), "1h");
  assert.equal(ago(2 * 86_400_000), "2d");
  assert.equal(ago(15 * 86_400_000), "2w");
});

test("searches titles, sources and messages", () => {
  const chat = { ...createConversation(), title: "Leave policy", documents: [{ name: "handbook.pdf" }], messages: [{ content: "Ten days" }] };
  for (const query of ["", "leave", "HANDBOOK", "ten days"]) assert.ok(matches(chat, query), query);
  assert.ok(!matches(chat, "invoice"));
});

test("remembers the answer length and ignores unknown values", () => {
  const items = new Map();
  const storage = { getItem: (k) => items.get(k) ?? null, setItem: (k, v) => items.set(k, v) };
  assert.equal(loadLength(storage), "balanced");
  saveLength("detailed", storage);
  assert.equal(loadLength(storage), "detailed");
  saveLength("huge", storage);
  assert.equal(loadLength(storage), "balanced");
});

test("summarises a website source", () => {
  assert.equal(siteSummary({ web_pages: 1 }), "1 page read");
  assert.equal(siteSummary({ web_pages: 20, truncated: true }), "20 pages read, site has more");
  assert.equal(siteSummary({ web_pages: 0 }), "");
});

test("lists each source once with its pages in order", () => {
  const pdf = (n, page) => ({ n, page, doc_id: "a", source: "Four_Years_One_Ledger.pdf" });
  const site = (n, source) => ({ n, page: null, doc_id: "b", source });
  const groups = groupSources([pdf(1, 2), pdf(2, 17), pdf(3, 12), pdf(4, 3), pdf(5, 12), site(6, "Refunds"), site(7, "Delivery")]);
  assert.deepEqual(groups.map((g) => g.label), ["Four Years One Ledger", "Refunds", "Delivery"]);
  assert.deepEqual(groups[0].pages.map((p) => p.page), [2, 3, 12, 17]);
  assert.deepEqual(groups[0].pages[2].passages.map((p) => p.n), [3, 5]);
  assert.equal(groups[0].passages.length, 5);
  assert.equal(groups[0].name, "Four_Years_One_Ledger.pdf");
  assert.deepEqual(groups[1].pages, []);
});
