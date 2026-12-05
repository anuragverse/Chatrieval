import { useEffect, useRef } from "react";
import { ANSWER_LENGTHS } from "../lib/conversations.js";
import { GlobeIcon, PlusIcon, SendIcon, StopIcon } from "./Icons.jsx";

export default function Composer({
  value,
  onChange,
  onSend,
  onStop,
  streaming,
  disabled,
  placeholder,
  maxLength,
  length,
  onLength,
  busy,
  sources,
  onAddFiles,
  onAddUrl,
  onShowSources,
}) {
  const ref = useRef(null);

  useEffect(() => {
    const box = ref.current;
    box.style.height = "auto";
    box.style.height = `${Math.min(box.scrollHeight, 160)}px`;
  }, [value]);

  const submit = (event) => {
    event?.preventDefault();
    if (!disabled && !streaming && value.trim()) onSend(value.trim());
  };

  return (
    <form className="composer" onSubmit={submit}>
      <textarea
        ref={ref}
        rows={1}
        value={value}
        maxLength={maxLength}
        disabled={disabled}
        placeholder={placeholder}
        aria-label="Your question"
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) submit(e);
        }}
      />
      <div className="composer-bar">
        <button type="button" className="tool square" onClick={onAddFiles} disabled={busy} aria-label="Attach files" title="Attach files">
          <PlusIcon />
        </button>
        <button type="button" className="tool web-tool" onClick={onAddUrl} aria-label="Web page" title="Add a web page">
          <GlobeIcon />
          <span>Web page</span>
        </button>
        {sources.total > 0 && (
          <button type="button" className="tool" onClick={onShowSources} title="Choose which sources to search">
            <span>
              {sources.selected} of {sources.total} <em>sources</em>
            </span>
          </button>
        )}
        <select
          className="length"
          value={length}
          onChange={(e) => onLength(e.target.value)}
          aria-label="Answer length"
          title="Answer length"
        >
          {ANSWER_LENGTHS.map((value) => (
            <option key={value} value={value}>
              {value[0].toUpperCase() + value.slice(1)}
            </option>
          ))}
        </select>
        {streaming ? (
          <button type="button" className="send" onClick={onStop} aria-label="Stop answering" title="Stop">
            <StopIcon />
          </button>
        ) : (
          <button type="submit" className="send" disabled={disabled || !value.trim()} aria-label="Send question" title="Send (Enter)">
            <SendIcon />
          </button>
        )}
      </div>
    </form>
  );
}
