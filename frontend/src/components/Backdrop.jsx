/* The slowly drifting background behind the chat.
   Its colours come from the theme variables in styles.css. */
export default function Backdrop() {
  return (
    <div className="scene" aria-hidden="true">
      <i className="glow one" />
      <i className="glow two" />
      <i className="ribbon" />
      <i className="grain" />
    </div>
  );
}
