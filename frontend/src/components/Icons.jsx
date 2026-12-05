/* Chatrieval's own small line icons, drawn on a 16px grid. */

function Icon({ children, ...props }) {
  return (
    <svg
      className="icon"
      width="16"
      height="16"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...props}
    >
      {children}
    </svg>
  );
}

export const PlusIcon = () => (
  <Icon><path d="M8 3v10M3 8h10" /></Icon>
);
export const SearchIcon = () => (
  <Icon><circle cx="7" cy="7" r="4.25" /><path d="m10.2 10.2 3 3" /></Icon>
);
export const FileAddIcon = () => (
  <Icon><path d="M9 2H4.5A1.5 1.5 0 0 0 3 3.500v9A1.500 1.500 0 0 0 4.500 14h7a1.500 1.500 0 0 0 1.500-1.500V6L9 2Z" /><path d="M8 7.500v4M6 9.500h4" /></Icon>
);
export const GlobeIcon = () => (
  <Icon><circle cx="8" cy="8" r="5.75" /><path d="M2.4 8h11.2M8 2.3c3.2 3.4 3.2 8 0 11.4M8 2.3c-3.2 3.4-3.2 8 0 11.4" /></Icon>
);
export const ChatIcon = () => (
  <Icon><path d="M3 3.500h10v7.500H7.500L4.500 13.500V11H3Z" /></Icon>
);
export const SidebarIcon = () => (
  <Icon><rect x="2" y="3" width="12" height="10" rx="2" /><path d="M6.25 3v10" /></Icon>
);
export const CloseIcon = () => (
  <Icon><path d="m4 4 8 8M12 4l-8 8" /></Icon>
);
export const EditIcon = () => (
  <Icon><path d="M3 13l.7-3L10.500 3.200a1.400 1.400 0 0 1 2 2L5.800 12.200 3 13Z" /></Icon>
);
export const SendIcon = () => (
  <Icon><path d="M8 13V3.500M4 7.500l4-4 4 4" /></Icon>
);
export const StopIcon = () => (
  <Icon><rect x="4.5" y="4.5" width="7" height="7" rx="1.5" fill="currentColor" /></Icon>
);
export const SunIcon = () => (
  <Icon><circle cx="8" cy="8" r="2.75" /><path d="M8 1.500v1.500M8 13v1.500M1.500 8H3M13 8h1.500M3.400 3.400l1 1M11.600 11.600l1 1M3.400 12.600l1-1M11.600 4.400l1-1" /></Icon>
);
export const MoonIcon = () => (
  <Icon><path d="M13 9.500A5.500 5.500 0 0 1 6.500 3 5.500 5.500 0 1 0 13 9.500Z" /></Icon>
);
