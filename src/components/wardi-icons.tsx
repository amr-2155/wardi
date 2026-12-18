"use client";

/* ==========================================================================
   Wardi icon set

   Drawn for this app instead of pulled from a generic icon pack. One grid
   (24×24), one stroke weight (1.8), round caps and joins everywhere, and a
   shared 20% of the box left as breathing room so nothing touches the edge at
   24px. Every glyph is stroke-only and inherits currentColor, so the same
   component works on the deep-green home canvas and on the light theme.

   The set leans on the app's own vocabulary: the open mushaf, the ribbon
   bookmark, the eight-point star. Meanings match the labels exactly — these
   replace the previous lucide glyphs one for one.
   ========================================================================== */

type IconProps = {
  size?: number;
  strokeWidth?: number;
  className?: string;
};

function Icon({ size = 24, strokeWidth = 1.8, className, children }: IconProps & { children: React.ReactNode }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className ? `wardi-icon ${className}` : "wardi-icon"}
      aria-hidden="true"
      focusable="false"
    >
      {children}
    </svg>
  );
}

/* ── Bottom navigation ───────────────────────────────────────────────────── */

/* Home tab: the open mushaf. */
export function IconWardi(p: IconProps) {
  return (
    <Icon {...p}>
      <path d="M12 7.3c-1.5-1.3-3.4-2-5.4-2H4.7v11.3h1.9c2 0 3.9.7 5.4 2 1.5-1.3 3.4-2 5.4-2h1.9V5.3h-1.9c-2 0-3.9.7-5.4 2z" />
      <path d="M12 7.3v11.3" />
    </Icon>
  );
}

/* Progress tab: rising steps, the same three bars the app uses. */
export function IconProgress(p: IconProps) {
  return (
    <Icon {...p}>
      <path d="M5.6 19.1v-4.3" />
      <path d="M12 19.1v-7.8" />
      <path d="M18.4 19.1V7.7" />
      <path d="M4.6 21.2h14.8" opacity="0" />
    </Icon>
  );
}

/* Library tab: two books standing on a shelf. */
export function IconLibrary(p: IconProps) {
  return (
    <Icon {...p}>
      <path d="M4.5 19.6h15" />
      <path d="M6.7 19.6V7.2c0-.7.5-1.2 1.2-1.2h1.5c.7 0 1.2.5 1.2 1.2v12.4" />
      <path d="M13.1 19.6V8.8c0-.7.5-1.2 1.2-1.2h1.5c.7 0 1.2.5 1.2 1.2v10.8" />
    </Icon>
  );
}

/* Settings tab: gear with eight rounded teeth. */
export function IconSettings(p: IconProps) {
  return (
    <Icon {...p}>
      <path d="M10.68 5.23 A6.9 6.9 0 0 1 13.32 5.23 L13.23 6.90 A5.25 5.25 0 0 1 14.74 7.52 L15.86 6.28 A6.9 6.9 0 0 1 17.72 8.14 L16.48 9.26 A5.25 5.25 0 0 1 17.10 10.77 L18.77 10.68 A6.9 6.9 0 0 1 18.77 13.32 L17.10 13.23 A5.25 5.25 0 0 1 16.48 14.74 L17.72 15.86 A6.9 6.9 0 0 1 15.86 17.72 L14.74 16.48 A5.25 5.25 0 0 1 13.23 17.10 L13.32 18.77 A6.9 6.9 0 0 1 10.68 18.77 L10.77 17.10 A5.25 5.25 0 0 1 9.26 16.48 L8.14 17.72 A6.9 6.9 0 0 1 6.28 15.86 L7.52 14.74 A5.25 5.25 0 0 1 6.90 13.23 L5.23 13.32 A6.9 6.9 0 0 1 5.23 10.68 L6.90 10.77 A5.25 5.25 0 0 1 7.52 9.26 L6.28 8.14 A6.9 6.9 0 0 1 8.14 6.28 L9.26 7.52 A5.25 5.25 0 0 1 10.77 6.90 Z" />
      <circle cx="12" cy="12" r="2.7" />
    </Icon>
  );
}

/* Alert tab — a bell with a clear clapper, used to mark what is already late. */
export function IconAlert(p: IconProps) {
  return (
    <Icon {...p}>
      <path d="M12 4.6a4.9 4.9 0 0 0-4.9 4.9c0 3.6-1.1 5.2-1.6 5.8-.2.3 0 .7.4.7h12.2c.4 0 .6-.4.4-.7-.5-.6-1.6-2.2-1.6-5.8A4.9 4.9 0 0 0 12 4.6Z" />
      <path d="M10.3 18.6a1.9 1.9 0 0 0 3.4 0" />
    </Icon>
  );
}

/* ── Home screen ─────────────────────────────────────────────────────────── */

/* Streak — flame with an inner flame. */
export function IconFlame(p: IconProps) {
  return (
    <Icon {...p}>
      <path d="M12 3.6c2.8 3.8 4.8 6.1 4.8 8.7a4.8 4.8 0 0 1-9.6 0c0-1.3.5-2.6 1.5-3.9" />
      <path d="M12 20.4a2.3 2.3 0 0 0 2.3-2.3c0-1.3-1.1-2.3-2.3-3.8-1.2 1.5-2.3 2.5-2.3 3.8a2.3 2.3 0 0 0 2.3 2.3z" />
    </Icon>
  );
}

/* Stats shortcut — rising line inside the chart frame. */
export function IconStats(p: IconProps) {
  return (
    <Icon {...p}>
      <path d="M4.4 16.1l4.3-4.3 3.1 3.1 7.8-7.8" />
      <path d="M15.3 7.1h4.3v4.3" />
      <path d="M4.4 19.8h15.2" />
    </Icon>
  );
}

/* Edit ward — two sliders. */
export function IconSliders(p: IconProps) {
  return (
    <Icon {...p}>
      <path d="M4.6 8.6h4.1M13.1 8.6h6.3" />
      <circle cx="10.9" cy="8.6" r="1.9" />
      <path d="M4.6 15.4h6.3M17.2 15.4h2.2" />
      <circle cx="14.4" cy="15.4" r="1.9" />
    </Icon>
  );
}

/* Read now — open mushaf. */
export function IconRead(p: IconProps) {
  return (
    <Icon {...p}>
      <path d="M12 6.8c-1.6-1.3-3.7-2-5.9-2H4.5v12.1h1.6c2.2 0 4.3.7 5.9 2 1.6-1.3 3.7-2 5.9-2h1.6V4.8h-1.6c-2.2 0-4.3.7-5.9 2z" />
      <path d="M12 6.8v12.1" />
    </Icon>
  );
}

/* Ward only — closed book with the ribbon bookmark. */
export function IconWardBook(p: IconProps) {
  return (
    <Icon {...p}>
      <path d="M7.1 3.9h9.8c1 0 1.8.8 1.8 1.8v12.6c0 1-.8 1.8-1.8 1.8H7.1c-1 0-1.8-.8-1.8-1.8V5.7c0-1 .8-1.8 1.8-1.8z" />
      <path d="M8.9 20.1V3.9" />
      <path d="M13.5 3.9v5.6l2-1.5 2 1.5V3.9" />
    </Icon>
  );
}

/* Next ward — calendar. */
export function IconCalendar(p: IconProps) {
  return (
    <Icon {...p}>
      <path d="M6.6 5.4h10.8c1 0 1.8.8 1.8 1.8v10.8c0 1-.8 1.8-1.8 1.8H6.6c-1 0-1.8-.8-1.8-1.8V7.2c0-1 .8-1.8 1.8-1.8z" />
      <path d="M8.7 3.4v3.7M15.3 3.4v3.7M4.8 10.3h14.4" />
    </Icon>
  );
}

/* Memorisation — open book with a check. */
export function IconHifz(p: IconProps) {
  return (
    <Icon {...p}>
      <path d="M12 6.8c-1.6-1.3-3.7-2-5.9-2H4.5v12.1h1.6c2.2 0 4.3.7 5.9 2 1.6-1.3 3.7-2 5.9-2h1.6V4.8h-1.6c-2.2 0-4.3.7-5.9 2z" />
      <path d="M12 6.8v12.1" />
      <path d="M9.1 12.6l1.9 1.9 3.5-3.6" />
    </Icon>
  );
}

/* Ayah of the day / tadabbur — four-point star plus a small companion star. */
export function IconSparkle(p: IconProps) {
  return (
    <Icon {...p}>
      <path d="M11.4 4.2c.5 3.3 2.3 5.1 5.6 5.6-3.3.5-5.1 2.3-5.6 5.6-.5-3.3-2.3-5.1-5.6-5.6 3.3-.5 5.1-2.3 5.6-5.6z" />
      <path d="M17.7 14.9c.3 1.6 1.1 2.4 2.7 2.7-1.6.3-2.4 1.1-2.7 2.7-.3-1.6-1.1-2.4-2.7-2.7 1.6-.3 2.4-1.1 2.7-2.7z" />
    </Icon>
  );
}

/* Defer — clock. */
export function IconClock(p: IconProps) {
  return (
    <Icon {...p}>
      <circle cx="12" cy="12" r="8.2" />
      <path d="M12 7.6V12l2.9 1.9" />
    </Icon>
  );
}

/* Streak shield. */
export function IconShield(p: IconProps) {
  return (
    <Icon {...p}>
      <path d="M12 3.6l6.4 2.3v5.3c0 3.6-2.5 6.6-6.4 8.2-3.9-1.6-6.4-4.6-6.4-8.2V5.9z" />
      <path d="M9.2 11.9l1.9 1.9 3.7-3.8" />
    </Icon>
  );
}

/* Ramadan — crescent with a star. */
export function IconMoonStar(p: IconProps) {
  return (
    <Icon {...p}>
      <path d="M15.2 4.3a8.1 8.1 0 1 0 4.5 11.2 6.6 6.6 0 0 1-4.5-11.2z" />
      <path d="M17.9 4.1c.2 1.3.9 2 2.2 2.2-1.3.2-2 .9-2.2 2.2-.2-1.3-.9-2-2.2-2.2 1.3-.2 2-.9 2.2-2.2z" />
    </Icon>
  );
}

/* ── Small marks ─────────────────────────────────────────────────────────── */

export function IconCheck(p: IconProps) {
  return (
    <Icon {...p}>
      <path d="M5.4 12.7l4.2 4.2 9-9.1" />
    </Icon>
  );
}

export function IconChevronLeft(p: IconProps) {
  return (
    <Icon {...p}>
      <path d="M14.4 6.6L9 12l5.4 5.4" />
    </Icon>
  );
}

export function IconChevronDown(p: IconProps) {
  return (
    <Icon {...p}>
      <path d="M6.6 9.6L12 15l5.4-5.4" />
    </Icon>
  );
}
