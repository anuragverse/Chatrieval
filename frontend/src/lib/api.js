const API_URL = (
  import.meta.env?.VITE_API_URL || "http://127.0.0.1:8000"
).replace(/\/+$/, "");

export class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

export function errorText(data, status) {
  if (typeof data?.detail === "string") return data.detail;
  if (Array.isArray(data?.detail)) return "The request was not valid.";
  return `The server returned an error (HTTP ${status}).`;
}

const UNREACHABLE =
  "Could not reach the server. It may be waking up; try again shortly.";

async function request(path, options) {
  let response;
  try {
    response = await fetch(`${API_URL}${path}`, options);
  } catch (error) {
    if (error.name === "AbortError") throw error;
    throw new ApiError(UNREACHABLE, 0);
  }
  if (response.status === 204) return null;
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    throw new ApiError(errorText(data, response.status), response.status);
  }
  return data;
}

const json = (body) => ({
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

export const getHealth = () => request("/api/health");
export const getSession = (id) => request(`/api/sessions/${id}`);
export const deleteSession = (id) =>
  request(`/api/sessions/${id}`, { method: "DELETE" });
export const deleteDocument = (id, docId) =>
  request(`/api/sessions/${id}/documents/${docId}`, { method: "DELETE" });
export const addUrl = (url, sessionId, crawl = false) =>
  request("/api/documents/url", json({ url, session_id: sessionId, crawl }));

/* XMLHttpRequest, because fetch cannot report upload progress. */
export function uploadFiles(files, sessionId, onProgress) {
  const body = new FormData();
  files.forEach((file) => body.append("files", file));
  if (sessionId) body.append("session_id", sessionId);

  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `${API_URL}/api/documents/upload`);
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress(event.loaded / event.total);
    };
    xhr.onerror = () => reject(new ApiError(UNREACHABLE, 0));
    xhr.onload = () => {
      let data = null;
      try {
        data = JSON.parse(xhr.responseText);
      } catch {
        /* handled below */
      }
      if (xhr.status >= 200 && xhr.status < 300 && data) resolve(data);
      else reject(new ApiError(errorText(data, xhr.status), xhr.status));
    };
    xhr.send(body);
  });
}

/* Splits a server-sent-events buffer into complete events and the remainder. */
export function parseEvents(buffer) {
  const blocks = buffer.split("\n\n");
  const rest = blocks.pop();
  const events = [];
  for (const block of blocks) {
    let event = "message";
    let data = "";
    for (const line of block.split("\n")) {
      if (line.startsWith("event: ")) event = line.slice(7);
      else if (line.startsWith("data: ")) data += line.slice(6);
    }
    if (data) events.push({ event, data: JSON.parse(data) });
  }
  return { events, rest };
}

export async function streamChat(payload, { signal, onEvent }) {
  let response;
  try {
    response = await fetch(`${API_URL}/api/chat/stream`, {
      ...json(payload),
      signal,
    });
  } catch (error) {
    if (error.name === "AbortError") throw error;
    throw new ApiError(UNREACHABLE, 0);
  }
  if (!response.ok) {
    const data = await response.json().catch(() => null);
    throw new ApiError(errorText(data, response.status), response.status);
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let finished = false;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const { events, rest } = parseEvents(buffer);
    buffer = rest;
    for (const { event, data } of events) {
      if (event === "error") throw new ApiError(data.detail, 502);
      if (event === "done") finished = true;
      onEvent(event, data);
    }
  }
  if (!finished) throw new ApiError("The answer was cut off. Try again.", 0);
}
