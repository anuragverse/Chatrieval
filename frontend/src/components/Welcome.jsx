export const SUGGESTIONS = [
  "Summarize this document",
  "What are the key points?",
  "List the important dates and numbers",
];

function greeting(hour = new Date().getHours()) {
  if (hour < 12) return "Good morning";
  return hour < 18 ? "Good afternoon" : "Good evening";
}

/* The start screen of an empty conversation. */
export default function Welcome({ ready, sources, chats, onAsk, menu, status, children }) {
  return (
    <div className="home">
      <div className="home-top">
        {menu}
        {status}
      </div>

      <section className="welcome">
        <h2>{greeting()}</h2>
        {children}

        <p className="stats">
          <span className="stat on">
            <b>{sources}</b> {sources === 1 ? "source" : "sources"} selected
          </span>
          <span className="stat">
            <b>{chats}</b> {chats === 1 ? "chat" : "chats"} saved
          </span>
        </p>

        {ready && (
          <div className="suggestions">
            {SUGGESTIONS.map((s) => (
              <button type="button" key={s} onClick={() => onAsk(s)}>
                {s}
              </button>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
