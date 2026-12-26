// Нарисованные вручную SVG-реакции для чата и стола (viewBox 0 0 48 48).
// Ключи совпадают с белым списком REACTIONS в net/protocol.

/** Нарисованные вручную реакции. Ключи совпадают с белым списком REACTIONS. */
export const REACTION_SVGS = {
  bravo: `<svg viewBox="0 0 48 48" aria-hidden="true" focusable="false">
    <path d="M18 23l6.4-12.6c1.3-2.6 5-1.9 5.4 1l.4 6.8h7.6c2.8 0 4.7 2.6 4 5.4L38.6 35c-.5 2-2.3 3.3-4.4 3.3H18z" fill="#E9B98E" stroke="#3B2418" stroke-width="2.2" stroke-linejoin="round"/>
    <rect x="7" y="23" width="10" height="16" rx="2.6" fill="#C8372D" stroke="#3B2418" stroke-width="2.2"/>
    <path d="M22.5 27.5h8M21.5 32h8" stroke="#3B2418" stroke-width="1.6" stroke-linecap="round" opacity=".55"/>
    <path d="M27 8l1.4-4M35 10l3.4-3" stroke="#B8955A" stroke-width="2.4" stroke-linecap="round"/>
  </svg>`,
  aha: `<svg viewBox="0 0 48 48" aria-hidden="true" focusable="false">
    <circle cx="24" cy="24" r="19" fill="#F2C99B" stroke="#3B2418" stroke-width="2.2"/>
    <path d="M11 18c3-4.2 8-4.2 11 0M26 18c3-4.2 8-4.2 11 0" fill="none" stroke="#3B2418" stroke-width="2.2" stroke-linecap="round"/>
    <path d="M14 26c3 9 17 9 20 0z" fill="#FFF7EC" stroke="#3B2418" stroke-width="2.2" stroke-linejoin="round"/>
    <path d="M16 29h16" stroke="#3B2418" stroke-width="1.4" stroke-linecap="round" opacity=".45"/>
  </svg>`,
  oh: `<svg viewBox="0 0 48 48" aria-hidden="true" focusable="false">
    <circle cx="24" cy="24" r="19" fill="#F2C99B" stroke="#3B2418" stroke-width="2.2"/>
    <circle cx="17" cy="20" r="2.7" fill="#3B2418"/><circle cx="31" cy="20" r="2.7" fill="#3B2418"/>
    <path d="M11 12.5c3-2.4 7-2.8 10-1.2M27 11.3c3-1.6 7-1.2 10 1.2" fill="none" stroke="#3B2418" stroke-width="2" stroke-linecap="round"/>
    <ellipse cx="24" cy="32" rx="4.8" ry="6.2" fill="#7A2A22" stroke="#3B2418" stroke-width="2.2"/>
  </svg>`,
  clap: `<svg viewBox="0 0 48 48" aria-hidden="true" focusable="false">
    <g fill="#E9B98E" stroke="#3B2418" stroke-width="2.2" stroke-linejoin="round">
      <path d="M5 35l9-19c1.6-3.4 6.2-2.3 6.4 1.2l.3 4.6 2.6-9.4c.8-2.8 4.8-2.8 5.8 0l2.4 7-1.4 15.4c-.2 2.4-2 4.2-4.4 4.2H9.6C6.4 39 4 37 5 35z"/>
      <path d="M21 25.6c1.8 1.2 3 3 3.4 5.2M16 25c1.6 1.2 2.6 2.8 3 4.8" fill="none" stroke-width="1.6" opacity=".6"/>
    </g>
    <path d="M33 19l9-11M37 25l11-6M28 14l4-11" fill="none" stroke="#DCC08A" stroke-width="2.6" stroke-linecap="round"/>
  </svg>`,
  think: `<svg viewBox="0 0 48 48" aria-hidden="true" focusable="false">
    <path d="M11 9h26a6 6 0 0 1 6 6v12a6 6 0 0 1-6 6H23l-8 8v-8h-4a6 6 0 0 1-6-6V15a6 6 0 0 1 6-6z" fill="#F4EFE4" stroke="#3B2418" stroke-width="2.2" stroke-linejoin="round"/>
    <circle cx="15" cy="21" r="2.4" fill="#3B2418"/><circle cx="24" cy="21" r="2.4" fill="#3B2418"/><circle cx="33" cy="21" r="2.4" fill="#3B2418"/>
  </svg>`,
  luck: `<svg viewBox="0 0 48 48" aria-hidden="true" focusable="false">
    <g fill="#4E8B57" stroke="#22402A" stroke-width="2.2" stroke-linejoin="round">
      <path d="M24 24C17.5 22.5 11 18.5 12.5 12 19 11 23 17 24 24z"/>
      <path d="M24 24c.8-7 5-13 11.5-12 1 6.5-4.5 11-11.5 12z"/>
      <path d="M24 24c6.5 1.5 13 5.5 11.5 12-6.5 1-10.5-5-11.5-12z"/>
      <path d="M24 24c-.8 7-5 13-11.5 12-1-6.5 4.5-11 11.5-12z"/>
    </g>
    <path d="M24.5 25c1.2 7.5-.2 12.5-3.2 18" fill="none" stroke="#22402A" stroke-width="2.4" stroke-linecap="round"/>
    <circle cx="24" cy="24" r="2.2" fill="#DCC08A" stroke="#22402A" stroke-width="1.4"/>
  </svg>`,
};

export const REACTION_LABELS = {
  bravo: 'Браво',
  aha: 'Ага!',
  oh: 'Ого!',
  clap: 'Аплодисменты',
  think: 'Хм…',
  luck: 'Удача',
};

export function reactionSvg(name) {
  return REACTION_SVGS[name] || REACTION_SVGS.aha;
}
