import { useCallback, useEffect, useState } from "react";
import App from "./App.jsx";
import Landing from "./components/Landing.jsx";

/* The front page is shown at "/", the chat at "/#chat". */
const CHAT = "#chat";

function readTheme() {
  try {
    return localStorage.getItem("chatrieval-theme") || "dark";
  } catch {
    return "dark";
  }
}

export default function Root() {
  const [theme, setTheme] = useState(readTheme);
  const [inChat, setInChat] = useState(() => window.location.hash === CHAT);
  /* Once opened, the chat stays mounted so a running answer or upload
     is not lost when visiting the front page. */
  const [chatOpened, setChatOpened] = useState(inChat);

  useEffect(() => {
    try {
      localStorage.setItem("chatrieval-theme", theme);
    } catch {
      /* private mode */
    }
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  useEffect(() => {
    const sync = () => {
      const chat = window.location.hash === CHAT;
      setInChat(chat);
      if (chat) setChatOpened(true);
    };
    window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
  }, []);

  const toggleTheme = useCallback(
    () => setTheme((t) => (t === "dark" ? "light" : "dark")),
    []
  );

  return (
    <>
      {!inChat && <Landing theme={theme} onToggleTheme={toggleTheme} />}
      {chatOpened && (
        <div hidden={!inChat}>
          <App theme={theme} onToggleTheme={toggleTheme} />
        </div>
      )}
    </>
  );
}
