// Hand-drawn icon set: one outline weight, soft pastel fills, no emoji fonts needed.
const PINK = '#ffc2d1', GOLD = '#ffe08a', SKY = '#c4e4ff', MINT = '#c8f0d4', PEACH = '#ffd3ad', LILAC = '#e0d4ff';
const dot = (x, y, r = 1.2) => `<circle cx="${x}" cy="${y}" r="${r}" fill="currentColor" stroke="none"/>`;
const face = mouth => `<circle cx="16" cy="16" r="12" fill="${GOLD}"/>${dot(11.5, 13.5)}${dot(20.5, 13.5)}${mouth}<g fill="${PINK}" stroke="none"><circle cx="9" cy="18.5" r="2"/><circle cx="23" cy="18.5" r="2"/></g>`;

const ICONS = {
  coin: `<circle cx="16" cy="16" r="12" fill="${GOLD}"/><path d="M16 9l2 4.500 4.800.500-3.600 3.200 1 4.800-4.200-2.500-4.200 2.500 1-4.800-3.600-3.200 4.800-.500z" fill="#fff" stroke-width="1.200"/>`,
  invite: `<path d="M13 19l6-6" /><path d="M15 9.5l2.5-2.5a5.3 5.3 0 017.5 7.500L22.500 17" fill="none"/><path d="M17 22.500L14.500 25a5.300 5.300 0 01-7.500-7.500L9.500 15" fill="none"/><path d="M25 22l1 2.500 2.500 1-2.500 1-1 2.500-1-2.500-2.500-1 2.500-1z" fill="${GOLD}"/>`,
  me: `<g fill="${PEACH}"><ellipse cx="16" cy="21" rx="7" ry="6"/><circle cx="6.500" cy="15" r="3"/><circle cx="12" cy="8.500" r="3.200"/><circle cx="20" cy="8.500" r="3.200"/><circle cx="25.500" cy="15" r="3"/></g>`,
  scores: `<path d="M10 5h12v7a6 6 0 01-12 0z" fill="${GOLD}"/><path d="M10 8H5.500c0 4 2 6 5 6M22 8h4.500c0 4-2 6-5 6M16 18v5" fill="none"/><path d="M10.500 27c0-2.500 2-4 5.500-4s5.500 1.500 5.500 4z" fill="${PEACH}"/><path d="M16 8l1 2 2 .300-1.500 1.400.400 2-1.900-1-1.900 1 .400-2L13 10.300l2-.300z" fill="#fff" stroke-width="1"/>`,
  shop: `<path d="M7 11h18l-1.500 16h-15z" fill="${PINK}"/><path d="M11.500 14V9a4.500 4.500 0 019 0v5" fill="none"/><path d="M16 22.500c-5-3-3.500-6.500-1.500-6.500 1 0 1.500.800 1.500 1.400 0-.600.500-1.400 1.500-1.400 2 0 3.500 3.500-1.500 6.500z" fill="#fff" stroke-width="1.200"/>`,
  menu: `<path d="M5 9h22M5 16h22M5 23h22" fill="none"/><circle cx="21" cy="9" r="3" fill="${SKY}"/><circle cx="11" cy="16" r="3" fill="${PINK}"/><circle cx="19" cy="23" r="3" fill="${MINT}"/>`,
  chat: `<path d="M5 8a4 4 0 014-4h14a4 4 0 014 4v10a4 4 0 01-4 4h-9l-7 6v-6a4 4 0 01-2-4z" fill="${SKY}"/>${dot(11, 13, 1.6)}${dot(16, 13, 1.6)}${dot(21, 13, 1.6)}`,
  jump: `<path d="M16 4l8 9h-5v7h-6v-7H8z" fill="${MINT}"/><path d="M8 25c5 3.500 11 3.500 16 0" fill="none"/>`,
  scoop: `<circle cx="16" cy="11" r="6.500" fill="#fff"/><path d="M13 9a3.500 3.500 0 013-2" fill="none" stroke-width="1.200"/><path d="M4 18c3 0 4 4 7 4h10c3 0 4-4 7-4-1 7-5 10-12 10S5 25 4 18z" fill="${PEACH}"/>`,
  emote: face('<path d="M11 19.500c2.500 3.500 7.500 3.500 10 0" fill="none"/>'),
  wave: `<path d="M10 17V9a2 2 0 014 0v6-9a2 2 0 014 0v9-7a2 2 0 014 0v10l2-3a2 2 0 013.400 2L23 25c-1.500 2.500-4 3.500-7 3.500-5 0-8-3.500-8-8v-5a2 2 0 014 0" fill="${PEACH}"/><path d="M5 9c.500-2 2-3.500 4-4" fill="none"/>`,
  happy: `<path d="M5 27l6-15 10 10z" fill="${LILAC}"/><path d="M17 10c0-3 2-5 5-5M21 16c3-1 5 0 6 2" fill="none"/>${dot(24, 10, 1.6)}<circle cx="14" cy="6" r="1.600" fill="${PINK}"/><circle cx="27" cy="24" r="1.600" fill="${GOLD}"/>`,
  laugh: face('<path d="M10 18h12c-1 8-11 8-12 0z" fill="#fff"/>'),
  sad: face('<path d="M11.500 22c2.500-3 6.500-3 9 0" fill="none"/><path d="M22 16c2 3 2 5 0 5s-2-2 0-5z" fill="#7fc8ff" stroke-width="1"/>'),
  love: `<path d="M16 27C3 19 4 7 11 6c3 0 5 2.500 5 4 0-1.500 2-4 5-4 7 1 8 13-5 21z" fill="${PINK}"/><path d="M8.500 12a4 4 0 013-2.500" fill="none" stroke="#fff"/>`,
  snow: `<circle cx="16" cy="16" r="11" fill="#fff"/><path d="M10 13a7 7 0 015-4.500" fill="none"/><g fill="${SKY}" stroke="none"><circle cx="20" cy="20" r="3"/><circle cx="12" cy="21" r="1.500"/></g>`,
  bubble: `<g fill="${PINK}"><circle cx="16" cy="9" r="5"/><circle cx="23" cy="14" r="5"/><circle cx="20" cy="22" r="5"/><circle cx="12" cy="22" r="5"/><circle cx="9" cy="14" r="5"/></g><circle cx="16" cy="16" r="4.500" fill="${GOLD}"/>`,
  balloon: `<path d="M16 4c6 0 9 5 9 10s-4 10-9 10-9-5-9-10 3-10 9-10z" fill="${SKY}"/><path d="M14 27l2-3 2 3z" fill="${SKY}"/><path d="M11 12a5.500 5.500 0 014-4.500" fill="none" stroke="#fff" stroke-width="2.200"/>`,
  acorn: `<path d="M8 14h16c0 8-4 13-8 14-4-1-8-6-8-14z" fill="${PEACH}"/><path d="M6 14c0-5 4.500-8 10-8s10 3 10 8z" fill="#c99a6a"/><path d="M16 6V3" fill="none"/>`,
  ice: `<circle cx="16" cy="16" r="13" fill="${SKY}" stroke="none"/><path d="M16 4v24M5.600 10l20.800 12M5.600 22l20.800-12M13 6l3 3 3-3M13 26l3-3 3 3M6 14l4-1-1-4M26 18l-4 1 1 4M6 18l4 1-1 4M26 14l-4-1 1-4" fill="none"/>`,
  double: `<circle cx="11" cy="19" r="8" fill="#fff"/><circle cx="21" cy="12" r="8" fill="${SKY}"/><path d="M18 9a4 4 0 013-2" fill="none" stroke="#fff"/>`,
  boom: `<path d="M16 3l3 7 7-3-3 7 6 3-7 2 2 8-7-4-5 6-1-8-7-1 6-5-4-7 8 2z" fill="${PEACH}"/><circle cx="16" cy="16" r="4" fill="${GOLD}"/>`,
  fast: `<path d="M19 3L8 18h7l-2 11 11-16h-7z" fill="${GOLD}"/><path d="M4 9h6M3 14h4M23 23h5" fill="none"/>`,
  giant: `<circle cx="15" cy="17" r="12" fill="${LILAC}"/><path d="M8 14a8 8 0 016-6" fill="none" stroke="#fff" stroke-width="2.200"/><path d="M26 2l1.200 3 3 1.200-3 1.200L26 10.500l-1.200-3-3-1.200 3-1.200z" fill="${GOLD}"/>`,
  boost: `<path d="M9 9h7l3 8 8 3c2 1 2 5 0 5H9z" fill="${MINT}"/><path d="M9 25v-4h19M16 13l-3 2M17.500 16l-3 2" fill="none"/><path d="M2 12h4M1 17h5M3 22h3" fill="none"/>`,
  shield: `<path d="M16 3l11 4v8c0 7-5 12-11 14C10 27 5 22 5 15V7z" fill="${LILAC}"/><path d="M16 21c-6-3.500-4.500-8-2-8 1.200 0 2 1 2 1.700 0-.700.800-1.700 2-1.700 2.500 0 4 4.500-2 8z" fill="#fff" stroke-width="1.200"/>`,
};

export function icon(name) {
  return `<svg class="ico" viewBox="0 0 32 32" aria-hidden="true" fill="#fff" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${ICONS[name] || ''}</svg>`;
}
// Buttons marked data-icon="name" get the drawing above their caption.
export function decorate(root = document) {
  for (const el of root.querySelectorAll('[data-icon]')) if (!el.querySelector('.ico')) el.insertAdjacentHTML('afterbegin', icon(el.dataset.icon));
}
