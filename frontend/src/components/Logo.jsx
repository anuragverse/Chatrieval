/* The Chatrieval mark: a page that is also a speech bubble, with the
   passage it found picked out. Colours follow the theme. */
export default function Logo({ className = "" }) {
  return (
    <svg className={`logo ${className}`} viewBox="0 0 64 64" aria-hidden="true">
      <path className="logo-page" d="M16 4h24l18 18v22a9 9 0 0 1-9 9H27L9 63a2 2 0 0 1-3-1.700V14A10 10 0 0 1 16 4Z" />
      <path className="logo-fold" d="M40 4l18 18H46a6 6 0 0 1-6-6V4Z" />
      <rect className="logo-line" x="16" y="17" width="16" height="5" rx="2.500" />
      <rect className="logo-mark" x="14" y="27" width="36" height="11" rx="3.500" />
      <rect className="logo-line" x="16" y="43" width="24" height="5" rx="2.500" />
    </svg>
  );
}
