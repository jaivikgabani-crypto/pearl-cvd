// Light / dark mode (owner 10-12-2026). The choice is kept on this device; "system" follows the phone's own setting.
// THEME_SCRIPT runs in <head> before the first paint so a dark phone never flashes white.
export type ThemeChoice = 'system' | 'light' | 'dark';
export const THEME_KEY = 'pearl-theme';
const BAR = { light: '#f3f5f8', dark: '#0b1017' };

export const THEME_SCRIPT = `(function(){try{var c=localStorage.getItem('${THEME_KEY}')||'system';var d=c==='dark'||(c==='system'&&matchMedia('(prefers-color-scheme: dark)').matches);
document.documentElement.setAttribute('data-theme',d?'dark':'light');var m=document.querySelector('meta[name="theme-color"]');if(m)m.setAttribute('content',d?'${BAR.dark}':'${BAR.light}');}catch(e){}})();`;

export function getTheme(): ThemeChoice {
  try { const v = localStorage.getItem(THEME_KEY); return v === 'light' || v === 'dark' ? v : 'system'; } catch { return 'system'; }
}
export function applyTheme(c: ThemeChoice = getTheme()) {
  const dark = c === 'dark' || (c === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
  document.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.setAttribute('content', dark ? BAR.dark : BAR.light));
}
export function setTheme(c: ThemeChoice) {
  try { if (c === 'system') localStorage.removeItem(THEME_KEY); else localStorage.setItem(THEME_KEY, c); } catch { /* private mode: this visit only */ }
  applyTheme(c);
}
/** follow the phone switching between light and dark while the app is open (only when the choice is "system") */
export function watchSystemTheme(): () => void {
  const mq = matchMedia('(prefers-color-scheme: dark)'); const on = () => { if (getTheme() === 'system') applyTheme('system'); };
  mq.addEventListener('change', on); return () => mq.removeEventListener('change', on);
}
