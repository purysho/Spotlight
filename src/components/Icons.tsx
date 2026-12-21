import type { SVGProps } from 'react';

type IconProps = SVGProps<SVGSVGElement> & { size?: number };

function base({ size = 20, ...props }: IconProps) {
  return {
    width: size,
    height: size,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.8,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true,
    focusable: false as const,
    ...props,
  };
}

/** The Spotlight mark: a round stage and a beam, never a roulette wheel. */
export function BrandMark({ size = 40, ...props }: { size?: number } & SVGProps<SVGSVGElement>) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" fill="none" aria-hidden="true" focusable="false" {...props}>
      <rect width="48" height="48" rx="14" fill="var(--brand-ink)" />
      <path d="M24 5.5 34.5 27H13.5L24 5.5Z" fill="var(--amber)" opacity="0.94" />
      <path d="M24 11.5 30.6 27H17.4L24 11.5Z" fill="var(--on-brand)" opacity="0.72" />
      <ellipse cx="24" cy="34" rx="13.5" ry="5.5" fill="var(--teal)" />
      <ellipse cx="24" cy="34" rx="13.5" ry="5.5" stroke="var(--on-brand)" strokeOpacity="0.55" strokeWidth="1.2" />
      <ellipse cx="24" cy="34" rx="6.3" ry="2.4" fill="var(--amber)" />
    </svg>
  );
}

export const IconClasses = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M4 6.5h16v13H4z" />
    <path d="M4 10.5h16M9 10.5v9" />
  </svg>
);
export const IconSession = (p: IconProps) => (
  <svg {...base(p)}>
    <circle cx="12" cy="14.5" r="6.5" />
    <circle cx="12" cy="14.5" r="2.5" />
    <path d="m12 2.5 4.2 7.2H7.8L12 2.5Z" />
  </svg>
);
export const IconHistory = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3L4.5 8.7" />
    <path d="M4.5 4.5v4.3h4.3M12 7.5V12l3 1.8" />
  </svg>
);
export const IconSettings = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M5 7h14M5 12h14M5 17h14" />
    <circle cx="9" cy="7" r="2" fill="var(--surface)" />
    <circle cx="15" cy="12" r="2" fill="var(--surface)" />
    <circle cx="8" cy="17" r="2" fill="var(--surface)" />
  </svg>
);
export const IconPlus = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M12 5v14M5 12h14" />
  </svg>
);
export const IconClose = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="m6 6 12 12M18 6 6 18" />
  </svg>
);
export const IconCheck = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="m5 12.5 4.3 4.3L19 7" />
  </svg>
);
export const IconArrowLeft = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M19 12H5M11 6l-6 6 6 6" />
  </svg>
);
export const IconArrowRight = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M5 12h14M13 6l6 6-6 6" />
  </svg>
);
export const IconUndo = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M9 8 5 12l4 4" />
    <path d="M5 12h8.5a5.5 5.5 0 0 1 0 11H11" transform="translate(0 -3)" />
  </svg>
);
export const IconPlay = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M8 5.5v13l10.5-6.5L8 5.5Z" fill="currentColor" stroke="none" />
  </svg>
);
export const IconPause = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M8 5.5v13M16 5.5v13" strokeWidth="2.6" />
  </svg>
);
export const IconEye = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M2.5 12s3.5-6 9.5-6 9.5 6 9.5 6-3.5 6-9.5 6-9.5-6-9.5-6Z" />
    <circle cx="12" cy="12" r="2.6" />
  </svg>
);
export const IconMonitor = (p: IconProps) => (
  <svg {...base(p)}>
    <rect x="3" y="4.5" width="18" height="12.5" rx="1.5" />
    <path d="M8 20.5h8M12 17v3.5" />
  </svg>
);
export const IconShield = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M12 3 5 6v5.3c0 4.4 2.8 7.7 7 9.7 4.2-2 7-5.3 7-9.7V6l-7-3Z" />
    <path d="m9 12 2.2 2.2L15.2 10" />
  </svg>
);
export const IconTrash = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M4.5 7h15M9 7V4.5h6V7M7 7l.8 12h8.4L17 7M10 10.5v5M14 10.5v5" />
  </svg>
);
export const IconEdit = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="m4.5 19.5.9-4 10-10 3.1 3.1-10 10-4 .9ZM14 7l3 3" />
  </svg>
);
export const IconUpload = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M12 16V4.5M7.5 9 12 4.5 16.5 9M4.5 15.5v4h15v-4" />
  </svg>
);
export const IconDownload = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M12 4.5V16M7.5 11.5 12 16l4.5-4.5M4.5 15.5v4h15v-4" />
  </svg>
);
export const IconSpark = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M12 3.5 13.8 9l5.7 1.7-5.7 1.8L12 18l-1.8-5.5L4.5 10.7 10.2 9 12 3.5ZM18.5 16l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8.8-2.2Z" />
  </svg>
);
export const IconUsers = (p: IconProps) => (
  <svg {...base(p)}>
    <circle cx="9" cy="8" r="3" />
    <path d="M3.5 19.5c.5-3.3 2.5-5 5.5-5s5 1.7 5.5 5M16 5.5a3 3 0 0 1 0 5.8M17 14.8c2 .5 3.2 2 3.5 4.7" />
  </svg>
);
export const IconClock = (p: IconProps) => (
  <svg {...base(p)}>
    <circle cx="12" cy="12" r="8.5" />
    <path d="M12 7.5V12l3 2" />
  </svg>
);
export const IconChevron = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="m8 5 7 7-7 7" />
  </svg>
);
export const IconFile = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M6 3.5h7l5 5v12H6V3.5ZM13 3.5v5h5" />
  </svg>
);
export const IconLock = (p: IconProps) => (
  <svg {...base(p)}>
    <rect x="5" y="10.5" width="14" height="10" rx="2" />
    <path d="M8 10.5V8a4 4 0 0 1 8 0v2.5M12 14.5v2.5" />
  </svg>
);
export const IconRefresh = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M20 7v5h-5M4 17v-5h5" />
    <path d="M6.3 8.2A7 7 0 0 1 19.5 11M17.7 15.8A7 7 0 0 1 4.5 13" />
  </svg>
);
export const IconExpand = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M9 4.5H4.5V9M15 4.5h4.5V9M9 19.5H4.5V15M15 19.5h4.5V15" />
  </svg>
);
export const IconInfo = (p: IconProps) => (
  <svg {...base(p)}>
    <circle cx="12" cy="12" r="8.5" />
    <path d="M12 11v5.5M12 7.7v.3" />
  </svg>
);
export const IconChart = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M4.5 19.5h15M6.5 16v-5M11 16V6.5M15.5 16v-8M20 16v-3" />
  </svg>
);
