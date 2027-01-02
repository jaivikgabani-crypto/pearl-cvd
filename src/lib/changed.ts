'use client';
// "The data changed": after a save that reached the server, and on coming back to the app, the screens that keep their own copy read it again
// (02-01-2027). The floor, laser and polish boards refresh themselves (act(), poll()).
import { useEffect, useReducer } from 'react';

/** database functions that write; everything else called by name only reads (a typing draft is left out on purpose) */
const WRITES = new Set(['sync_push', 'scrap_piece', 'piece_add_photos', 'batch_crop_photos', 'kodllin_record', 'create_purchase', 'challan_add_photos', 'challan_remove_photo',
  'defect_type_save', 'closure_reason_save', 'obs_chip_save', 'utility_form_save', 'person_set_shift', 'set_person_permission', 'set_person_pin', 'reset_person_pin',
  'admin_person_add', 'admin_person_set', 'admin_set_owner', 'admin_device_add', 'telemetry_alarm_ack']);
export function isWrite(input: unknown, method?: string): boolean {
  const m = (method ?? 'GET').toUpperCase(); if (m === 'GET' || m === 'HEAD') return false;
  const path = String(input instanceof Request ? input.url : input).split('?')[0];
  const at = path.indexOf('/rest/v1/'); if (at < 0) return false;
  const [first, fn] = path.slice(at + 9).split('/');
  return first === 'rpc' ? WRITES.has(fn) : true;
}

const subs = new Set<() => void>(); let timer: ReturnType<typeof setTimeout> | undefined;
export const onDataChanged = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
/** several saves one after another count once */
export function dataChanged() { clearTimeout(timer); timer = setTimeout(() => subs.forEach((f) => f()), 150); }

/** back on screen after at least this long away */
const AWAY_MS = 5_000;
if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  let left = 0;
  const away = () => { left = left || Date.now(); };
  const back = () => {
    const since = left; left = 0;
    // never under a box being typed in (CLAUDE.md "Keyboard")
    if (since && Date.now() - since >= AWAY_MS && !document.activeElement?.matches('input, textarea, select')) dataChanged();
  };
  document.addEventListener('visibilitychange', () => (document.hidden ? away() : back()));
  window.addEventListener('blur', away); window.addEventListener('focus', () => { if (!document.hidden) back(); });
}

/** a number that goes up when the data changed: put it in the deps of a read */
export function useDataVersion(): number {
  const [v, bump] = useReducer((x: number) => x + 1, 0);
  useEffect(() => onDataChanged(bump), []);
  return v;
}
