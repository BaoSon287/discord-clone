import type { SVGProps } from "react";

export type IconName =
  | "discord" | "invite" | "crown" | "help" | "inbox" | "copy" | "back" | "forward" | "down" | "trash" | "apps" | "muted" | "edit" | "check" | "code"
  | "bell" | "camera" | "cameraOff" | "chevronDown" | "close" | "gift" | "hash"
  | "headphones" | "home" | "image" | "logout" | "menu" | "mic" | "micOff"
  | "more" | "phoneOff" | "pin" | "plus" | "search" | "send" | "settings"
  | "smile" | "sparkles" | "users" | "volume";

const paths: Record<IconName, React.ReactNode> = {
  discord: <path stroke="none" fill="currentColor" fillRule="evenodd" d="M5.1 4.8A17.2 17.2 0 0 1 9.3 3.5l.55 1.1a16 16 0 0 1 4.3 0l.55-1.1a17.2 17.2 0 0 1 4.2 1.3C21.9 9 23 13 23 16.8a17 17 0 0 1-5.7 2.9l-1.2-1.94 1.85-.93-.45-.38a13 13 0 0 1-11 0l-.45.38 1.85.93-1.2 1.94A17 17 0 0 1 1 16.8C1 13 2.1 9 5.1 4.8ZM6.25 12.4a2 2.3 0 1 0 4 0 2 2.3 0 1 0-4 0Zm7.5 0a2 2.3 0 1 0 4 0 2 2.3 0 1 0-4 0Z" />,
  crown: <path fill="currentColor" stroke="none" d="m1 5 6 5 5-8 5 8 6-5-3 13H4zM4 19.5h16V22H4z" />,
  invite: <><circle cx="9" cy="8" r="4" fill="currentColor"/><path d="M1 21v-2a8 5 0 0 1 16 0v2" fill="currentColor"/><path d="M20 6v7m-3.5-3.5h7"/></>,
  help: <><circle cx="12" cy="12" r="9"/><path d="M9 9a3 3 0 1 1 4 2.8q-1 .3-1 1.7m0 3h.01"/></>,
  inbox: <path d="M3 13 6 4h12l3 9v6H3zM3 13h5l1.5 2.5h5L16 13h5" />,
  copy: <><rect x="8" y="8" width="13" height="13" rx="2"/><path d="M15 5V3H3v12h2"/></>,
  back: <path d="M20 12H4l7-7M4 12l7 7"/>,
  forward: <path d="M4 12h16l-7-7m7 7-7 7"/>,
  down: <path d="M12 3v18l-7-7m7 7 7-7"/>,
  trash: <path d="M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7"/>,
  apps: <path fill="currentColor" stroke="none" d="M3 3h8v8H3zm10 1 7-2 2 7-7 2zM3 13h8v8H3zm14 0a4 4 0 1 1-.01 0"/>,
  muted: <path d="m2 2 20 20M4 14v-2a8 8 0 0 1 2-5M10 4a8 8 0 0 1 10 8v4M4 14h3v7H4z"/>,
  edit: <path d="m4 15 12-12 5 5L9 20l-6 1zM13 6l5 5"/>,
  check: <path d="m4 12 5 5 11-11"/>,
  code: <path d="m7 7-5 5 5 5m10-10 5 5-5 5M14 4l-4 16"/>,
  bell: <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4" />,
  camera: <><path d="M14.5 4 16 7h4a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2h4l1.5-3z" /><circle cx="12" cy="13" r="4" /></>,
  cameraOff: <><path d="m2 2 20 20M10 5h4l2 3h4a2 2 0 0 1 2 2v8M6.5 8H4a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h14" /><path d="M9 11a4 4 0 0 0 5 5" /></>,
  chevronDown: <path d="m6 9 6 6 6-6" />,
  close: <path d="M18 6 6 18M6 6l12 12" />,
  gift: <><path d="M20 12v10H4V12M2 7h20v5H2zM12 22V7" /><path d="M12 7H7.5A2.5 2.5 0 1 1 10 4.5C10 7 12 7 12 7Zm0 0h4.5A2.5 2.5 0 1 0 14 4.5C14 7 12 7 12 7Z" /></>,
  hash: <path d="M10 3 8 21M16 3l-2 18M4 9h16M3 15h16" />,
  headphones: <><path d="M4 14v-2a8 8 0 0 1 16 0v2" /><path d="M4 14h3v7H5a1 1 0 0 1-1-1zm16 0h-3v7h2a1 1 0 0 0 1-1z" /></>,
  home: <><path d="m3 11 9-8 9 8" /><path d="M5 10v11h14V10M9 21v-7h6v7" /></>,
  image: <><rect x="3" y="3" width="18" height="18" rx="3" /><circle cx="9" cy="9" r="2" /><path d="m21 15-5-5L5 21" /></>,
  logout: <><path d="M10 17l5-5-5-5M15 12H3" /><path d="M14 3h5a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-5" /></>,
  menu: <path d="M4 7h16M4 12h16M4 17h16" />,
  mic: <><rect x="9" y="2" width="6" height="12" rx="3" /><path d="M5 10a7 7 0 0 0 14 0M12 17v5M8 22h8" /></>,
  micOff: <><path d="m3 3 18 18M9 9v2a3 3 0 0 0 4.6 2.5M15 9V5a3 3 0 0 0-5.1-2.1M5 10a7 7 0 0 0 11.9 5M19 10a7 7 0 0 1-.6 2.8M12 17v5M8 22h8" /></>,
  more: <><circle cx="5" cy="12" r="1" fill="currentColor" stroke="none" /><circle cx="12" cy="12" r="1" fill="currentColor" stroke="none" /><circle cx="19" cy="12" r="1" fill="currentColor" stroke="none" /></>,
  phoneOff: <><path d="M10.7 13.3a15 15 0 0 0 3.9 0l2.6 4a2 2 0 0 0 2.4.8l2.1-.9a2 2 0 0 0 1.2-2.2C21.7 8.5 15.5 4 8.5 4S-4.7 8.5-5.9 15" transform="translate(4)" /><path d="m3 3 18 18" /></>,
  pin: <><path d="m12 17-5 5M8 3l13 13M15 4l5 5-3 3-5-5zM4 15l5 5 3-7-1-1z" /></>,
  plus: <path d="M12 5v14M5 12h14" />,
  search: <><circle cx="11" cy="11" r="7" /><path d="m20 20-4-4" /></>,
  send: <path d="m22 2-7 20-4-9-9-4zM22 2 11 13" />,
  settings: <><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1-2.8 2.8-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.6v.2h-4V21a1.7 1.7 0 0 0-1-1.6 1.7 1.7 0 0 0-1.9.3l-.1.1L4.2 17l.1-.1a1.7 1.7 0 0 0 .3-1.9A1.7 1.7 0 0 0 3 14H2.8v-4H3a1.7 1.7 0 0 0 1.6-1 1.7 1.7 0 0 0-.3-1.9L4.2 7 7 4.2l.1.1A1.7 1.7 0 0 0 9 4.6a1.7 1.7 0 0 0 1-1.6v-.2h4V3a1.7 1.7 0 0 0 1 1.6 1.7 1.7 0 0 0 1.9-.3l.1-.1L19.8 7l-.1.1a1.7 1.7 0 0 0-.3 1.9 1.7 1.7 0 0 0 1.6 1h.2v4H21a1.7 1.7 0 0 0-1.6 1Z" /></>,
  smile: <><circle cx="12" cy="12" r="9" /><path d="M8 14s1.5 2 4 2 4-2 4-2M9 9h.01M15 9h.01" /></>,
  sparkles: <><path d="m12 3 1.2 3.8L17 8l-3.8 1.2L12 13l-1.2-3.8L7 8l3.8-1.2zM19 14l.7 2.3L22 17l-2.3.7L19 20l-.7-2.3L16 17l2.3-.7zM5 14l.7 2.3L8 17l-2.3.7L5 20l-.7-2.3L2 17l2.3-.7z" /></>,
  users: <><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M22 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8" /></>,
  volume: <><path d="M11 5 6 9H2v6h4l5 4z" /><path d="M15.5 8.5a5 5 0 0 1 0 7M18 6a9 9 0 0 1 0 12" /></>
};

export function Icon({ name, size = 20, ...props }: SVGProps<SVGSVGElement> & { name: IconName; size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor"
      strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}>
      {paths[name]}
    </svg>
  );
}
