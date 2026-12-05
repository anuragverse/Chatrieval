export const CITE_PREFIX = "#cite-";

/* Some models write 【1†L1-L3】 instead of [1]. */
export function normalizeCitations(text) {
  return text.replace(/【(\d{1,2})[^】]*】/g, "[$1]");
}

export function citedNumbers(text) {
  return new Set(
    [...normalizeCitations(text).matchAll(/\[(\d{1,2})\]/g)].map((m) =>
      Number(m[1])
    )
  );
}

/* Remark plugin: turns [n] in prose (never in code) into a citation link. */
export function remarkCitations({ count }) {
  const walk = (node) => {
    if (!node.children || node.type === "link") return;
    node.children = node.children.flatMap((child) => {
      if (child.type !== "text") {
        walk(child);
        return [child];
      }
      return child.value
        .split(/(\[\d{1,2}\])/)
        .filter(Boolean)
        .map((part) => {
          const n = Number(/^\[(\d{1,2})\]$/.exec(part)?.[1]);
          if (!n || n > count) return { type: "text", value: part };
          return {
            type: "link",
            url: `${CITE_PREFIX}${n}`,
            children: [{ type: "text", value: String(n) }],
          };
        });
    });
  };
  return walk;
}

/* The sources under an answer: each document once, with the pages used.
   A website's pages have their own titles, so each is listed by its title. */
export function groupSources(sources) {
  const groups = new Map();
  for (const source of sources) {
    const key = `${source.doc_id}|${source.source}`;
    if (!groups.has(key)) {
      const file = /\.(pdf|docx|txt|md)$/i;
      const label = file.test(source.source)
        ? source.source.replace(file, "").replace(/_+/g, " ")
        : source.source;
      groups.set(key, { key, name: source.source, label, passages: [], pages: new Map() });
    }
    const group = groups.get(key);
    group.passages.push(source);
    if (source.page) {
      group.pages.set(source.page, [...(group.pages.get(source.page) ?? []), source]);
    }
  }
  return [...groups.values()].map((group) => ({
    ...group,
    pages: [...group.pages]
      .sort(([a], [b]) => a - b)
      .map(([page, passages]) => ({ page, passages })),
  }));
}
