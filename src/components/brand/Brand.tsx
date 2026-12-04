export function LogoMark({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 34 34" aria-hidden="true">
      <defs>
        <linearGradient id="myfin-logo-bars" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="var(--p)" />
          <stop offset="1" stopColor="var(--pd)" />
        </linearGradient>
      </defs>
      <rect x="2" y="16" width="7" height="14" rx="2.5" fill="url(#myfin-logo-bars)" />
      <rect
        x="13"
        y="8"
        width="7"
        height="22"
        rx="2.5"
        fill="url(#myfin-logo-bars)"
        opacity=".85"
      />
      <rect
        x="24"
        y="2"
        width="7"
        height="28"
        rx="2.5"
        fill="url(#myfin-logo-bars)"
        opacity=".65"
      />
    </svg>
  );
}

export function WalletArt({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 200 170" aria-hidden="true">
      <defs>
        <linearGradient id="myfin-wallet-b" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="var(--p)" />
          <stop offset="1" stopColor="var(--pd)" />
        </linearGradient>
        <linearGradient id="myfin-wallet-n" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="var(--s)" />
          <stop offset="1" stopColor="var(--navy)" />
        </linearGradient>
        <radialGradient id="myfin-wallet-g">
          <stop offset="0" stopColor="var(--p)" stopOpacity=".8" />
          <stop offset="1" stopColor="var(--pd)" stopOpacity="0" />
        </radialGradient>
      </defs>
      <ellipse cx="100" cy="148" rx="84" ry="16" fill="url(#myfin-wallet-g)" />
      <rect
        x="46"
        y="18"
        width="104"
        height="66"
        rx="10"
        fill="url(#myfin-wallet-b)"
        transform="rotate(-10 98 51)"
      />
      <rect
        x="58"
        y="34"
        width="40"
        height="6"
        rx="3"
        fill="var(--t)"
        opacity=".35"
        transform="rotate(-10 98 51)"
      />
      <rect
        x="22"
        y="46"
        width="146"
        height="98"
        rx="22"
        fill="url(#myfin-wallet-n)"
        stroke="var(--b)"
        strokeWidth="1.5"
      />
      <path d="M30 70h124" stroke="var(--b)" strokeWidth="1" opacity=".6" />
      <rect
        x="134"
        y="80"
        width="42"
        height="34"
        rx="14"
        fill="var(--s)"
        stroke="var(--p)"
        strokeWidth="1.5"
      />
      <circle cx="152" cy="97" r="6" fill="var(--p)" />
      <circle cx="178" cy="40" r="9" fill="var(--s)" stroke="var(--p)" strokeWidth="2" />
      <circle cx="16" cy="78" r="6" fill="var(--s)" stroke="var(--p)" strokeWidth="2" />
    </svg>
  );
}
