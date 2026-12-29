// Settings and personal data. Everything stays on this device.
const KEY = 'quran3d.';
const defaults = {
  lang: 'ar', theme: 'light', page: 1, turn3d: true, view3d: true, startClosed: true, tajweed: false, reciter: 'mahmoud-husary/r1', speed: 1, translation: 'english_saheeh', books: null, shelf: [], booksChecked: 0,
  bookmarks: [], readings: [], reading: null, textSize: null, goal: 0, today: { day: '', pages: [] }, plans: {}, days: {}, khatmas: [], fixed: {}, remindAt: '20:00', reminded: null, remind: { on: false, sent: null }, visits: { day: '', n: 0 }, keepAwake: true, whole: { pages: false, tajweed: false },
};
export function get(name) {
  try { const v = localStorage.getItem(KEY + name); return v === null ? structuredClone(defaults[name]) : JSON.parse(v); }
  catch { return structuredClone(defaults[name]); }
}
export function set(name, value) {
  try { localStorage.setItem(KEY + name, JSON.stringify(value)); } catch { /* private mode or full */ }
}
