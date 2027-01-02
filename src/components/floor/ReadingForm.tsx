'use client';
import { type FocusEvent, useEffect, useMemo, useRef, useState } from 'react';
import { usePinGate } from '@/components/SignOff';
import ValueTile from '@/components/ValueTile';
import { BatchName, Spinner, Swap } from '@/components/ui';
import { announce, readingAck } from '@/lib/saved';
import { act, batchTitle, type Floor, fmtHours, hhmm, hoursSince, type Machine, sheetTime } from '@/lib/floor';
import { batchTag } from '@/lib/batchName';
import type { PhotoRef } from '@/lib/photos';
import { uuid } from '@/lib/outbox';
import { useSession } from '@/lib/session';
import { isOwner } from '@/lib/desk';
import { useRecipesHidden } from '@/lib/recipeLock';
import { kindName, sizeOf } from '@/lib/moly';
import PhotoInput from '@/components/PhotoInput';
import PlanPicker from './PlanPicker';
import HandoverCard from './HandoverCard';
import ObsPicker from './ObsPicker';
import { allChips } from '@/lib/obsChips';
import { headKey } from '@/lib/runInsight';
import { NO_PLAN, obsText, okTags, type Plan, planGap, planPayload } from '@/lib/shiftHandover';
import { type Defect, defectDraft, DefectFields, defectEmpty, defectGap, defectNames, defectPayload, NO_DEFECT, useSameHolder } from './DefectReport';
import { useDraftState } from '@/lib/drafts';
import { agoText, ageMin, autofill, useTelemetry } from '@/lib/telemetry';

// Owner (02-12-2026, photo of the Running Sheet): Temp · Power (W) · RP · Chamber Pr. Set / Act. · Plenum Pr. Set / Act. — in that order.
// Set values are prefilled from the last reading; "Next" goes through them too, since the set can be changed (owner 10-12-2026,
// replaces "skipped by Next" of 02-12-2026). H2 and the rest are under "More".
type Note = 'same' | 'soon' | 'photos' | 'obs' | 'odd';
type F = { key: string; label: string; unit?: string; set?: boolean };
const MAIN: F[] = [{ key: 'temp', label: 'Temp', unit: '°C' }, { key: 'power', label: 'Power', unit: 'W' }, { key: 'ref_power', label: 'RP' },
  { key: 'chamber_set', label: 'Chamber Set', set: true }, { key: 'chamber', label: 'Chamber Act.' },
  { key: 'plenum_set', label: 'Plenum Set', set: true }, { key: 'plenum', label: 'Plenum Act.' }];
// Owner 02-12-2026: the gas recipe is set in the machine and not shown to operators except H2; nothing else (pieces, size) changes while running.
/** a tick that is also a defect goes into the defect report (owner 19-12-2026) */
const quick = () => allChips().flatMap((c) => (c.defect ? [{ tag: c.key, defect: headKey(c.defect) }] : []));
const H2: F = { key: 'h2', label: 'H2', unit: 'sccm' };
const PRE: F[] = [{ key: 'm_torr', label: 'Pressure', unit: 'mTorr' }, { key: 'moly_temp', label: 'Moly temp', unit: '°C' },
  { key: 'moly_h', label: 'Moly H', unit: 'mm' }, { key: 'total_pcs', label: 'Total pcs' }, { key: 'size', label: 'Size', unit: 'mm' }];
export default function ReadingForm({ m, floor, type, done, goEnd, goNext }:
  { m: Machine; floor: Floor; type: 'hourly' | 'pre_process'; done: () => void; goEnd: () => void; goNext: (code: string) => void }) {
  const { person, can, boot } = useSession(); const { gate, pinEl } = usePinGate({ allowOther: true });   // 0148: the next operator signs with their own PIN
  const recipeHidden = useRecipesHidden();
  const MORE = type === 'pre_process' ? PRE : [];
  const ALL = [...MAIN, H2, ...MORE];
  const start = useMemo(() => { const last: Record<string, unknown> = m.last_reading ?? {};
    return Object.fromEntries([...MAIN, H2, ...PRE].map((f) => [f.key, last[f.key] != null ? String(last[f.key]) : ''])); }, [m.last_reading]);
  const [v, setV] = useState<Record<string, string>>(start);
  const [more, setMore] = useState(false); const [photos, setPhotos] = useState<PhotoRef[]>([]); const [obs, setObs] = useState(''); const [tags, setTags] = useState<string[]>([]); const [plan, setPlan] = useState<Plan>(NO_PLAN); const [planErr, setPlanErr] = useState('');
  // owner 14-12-2026: a defect found while taking the reading opens here (not a new page) and is saved with the reading, under one PIN
  const [defectOpen, setDefectOpen] = useState(false); const held = useSameHolder(m); const DK = defectDraft(held); const [defect, setDefect] = useDraftState<Defect>(DK, 'defect', NO_DEFECT);   // the same draft as the defect page
  const refs = useRef<Record<string, HTMLInputElement | null>>({}); const [when, setWhen] = useState(''); const [askTime, setAskTime] = useState(false); const [check, setCheck] = useState<null | { thenNext: boolean; notes: Note[]; soonMin?: number; odd?: string[] }>(null);
  const [defectErr, setDefectErr] = useState('');
  const [need, setNeed] = useState<{ keys: string[]; photos: boolean }>({ keys: [], photos: false });
  const obsRef = useRef<HTMLTextAreaElement | null>(null); const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState<string | null>(null);   // after 'Save only': walk on to the next running machine (owner 21-12-2026)
  // next running machine in number order, PE01 → PE02 → …, back to the first after the last (owner 12-12-2026)
  const next = useMemo(() => { const run = floor.machines.filter((x) => x.state === 'operational' && !x.cycle?.shutdown_at && x.id !== m.id)
    .sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }));
    return run.find((x) => x.code.localeCompare(m.code, undefined, { numeric: true }) > 0) ?? run[0]; }, [floor.machines, m.id, m.code]);
  // live telemetry (0187, owner 28-12-2026): with a reading under 10 min old the parameter boxes fold into one read-only card and
  // the machine's values are saved as they are; "Enter manually" opens the boxes, and so does old or no data. A back-dated
  // reading is always typed. Chamber / plenum set come from the PLC when the collector hears it; else, like the gas set points, they carry on from the last reading.
  const tel = useTelemetry(person?.personId); const live = tel.list.find((x) => x.machine_id === m.id); const [manual, setManual] = useState(false);
  // live data never changes a box someone is in, or has typed in (owner 29-12-2026): while a box has the cursor the form keeps its shape and values;
  // `own` = typed before the data came (every box stays), `mine` = the boxes typed beside the live card
  const [own, setOwn] = useState(false); const [mine, setMine] = useState<string[]>([]); const [kept, setKept] = useState<Record<string, string> | null>(null);
  const release = useRef<ReturnType<typeof setTimeout>>(undefined); useEffect(() => () => clearTimeout(release.current), []);
  const fill: Record<string, string> = manual || own || when ? {} : kept ?? Object.fromEntries(Object.entries(autofill(live, tel.now, type)).filter(([k]) => !mine.includes(k))); const liveMode = Object.keys(fill).length > 0;
  const vals: Record<string, string> = liveMode ? { ...v, ...fill } : v; const fillKey = liveMode ? JSON.stringify(fill) : '';
  // kept in the boxes too, so they hold the latest values if the data stops while the form is open
  const [taken, setTaken] = useState<Record<string, string> | null>(null);
  useEffect(() => { if (!fillKey) return; const f = JSON.parse(fillKey) as Record<string, string>; setV((s) => ({ ...s, ...f })); setTaken(f); }, [fillKey]);
  // back-dated: the machine's values are not that time's, so whatever nobody has changed goes back to the last reading
  useEffect(() => { if (!when || !taken) return; setV((s) => ({ ...s, ...Object.fromEntries(Object.entries(taken).filter(([k, x]) => s[k] === x).map(([k]) => [k, start[k]])) })); setTaken(null); }, [when, taken, start]);
  const liveAge = ageMin(live, tel.now); const stopped = !liveMode && !manual && !!taken;
  if (!person) return null;
  if (saved !== null) return (
    <div className="space-y-3 rounded-2xl bg-emerald-50 p-4 ring-1 ring-inset ring-emerald-200" role="status">
      <p className="font-semibold text-emerald-900">✓ Reading saved · {m.code}{saved ? ` · ${saved}` : ''}</p>
      {next && <button onClick={() => goNext(next.code)} className="flex h-16 w-full items-center justify-between rounded-2xl btn-liquid px-5 text-lg font-semibold">
        <span>Next → {next.code}</span><span aria-hidden>→</span></button>}
      <button onClick={done} className="h-12 w-full rounded-xl text-sm font-semibold text-slate-700 ring-1 ring-inset ring-slate-300">Back to machines</button>
    </div>);
  if (m.cycle?.shutdown_at) return <p className="rounded-2xl bg-amber-50 p-4 text-amber-900">{m.code} is shut down. No more readings in this run: open the chamber and enter the result.</p>;
  const fields = more ? ALL : [...MAIN, H2];
  // beside the live card only what the machine does not send stays a box (a set point only when there is no last one)
  const open = liveMode ? fields.filter((f) => !(f.key in fill) && (!f.set || start[f.key] === '')) : fields;
  const growing = m.state === 'operational'; const attached = !defectEmpty(defect); const names = defectNames(defect);
  const changedKeys = ALL.filter((f) => vals[f.key] !== start[f.key]).map((f) => f.key);
  const save = async (thenNext: boolean, force = false) => {
    const withDefect = !defectEmpty(defect);   // owner 19-12-2026: a filled report stays attached when its section is folded
    const at = (when && sheetTime(when)) || new Date();
    if (m.cycle && at < new Date(m.cycle.start_at)) { setAskTime(true); return; }
    const pg = planGap(plan.items); setPlanErr(pg ?? ''); if (pg) { document.querySelector('[aria-label="Plan"]')?.scrollIntoView({ block: 'center', behavior: 'smooth' }); return; }
    const seen = obsText(tags, obs);
    const gap = withDefect ? defectGap(held, defect) : null; setDefectErr(gap ? `Tap the pieces with ${gap} on the holder.` : ''); if (gap) { setDefectOpen(true); return; }
    // owner 14-12-2026: every value and 3 photos are needed for an hourly reading; nothing is saved with a blank
    if (type === 'hourly') {
      const empty = [...MAIN, H2].filter((f) => vals[f.key] === '' || Number.isNaN(Number(vals[f.key]))).map((f) => f.key);
      setNeed({ keys: empty, photos: photos.length < 3 });
      if (empty.length || photos.length < 3) { if (empty.length) refs.current[empty[0]]?.focus(); else obsRef.current?.closest('section')?.scrollIntoView({ block: 'center', behavior: 'smooth' }); return; }
    }
    // owner 14-12-2026: everything worth a second look is asked once, together, before the PIN: nothing changed, a reading
    // minutes ago (a double tap or the wrong machine), fewer than 3 photos (a good reading has 3), no observation written
    if (!force && type === 'hourly') {
      const gapMin = m.last_reading && m.last_reading.record_type === 'hourly' ? Math.abs(at.getTime() - new Date(m.last_reading.taken_at).getTime()) / 60_000 : Infinity;
      const notes: Note[] = [];
      if (!liveMode && !changedKeys.length && !seen && !plan.items.length && !withDefect) notes.push('same');
      if (gapMin < 15) notes.push('soon');
      if (photos.length < 3) notes.push('photos');
      // a value far from the last one is usually a typing slip (e.g. 12 for 1012): ask to check it
      const odd = [...MAIN, H2].filter((f) => { const a = Number(vals[f.key]), b = Number(start[f.key]); return start[f.key] !== '' && b !== 0 && Math.abs(a - b) / Math.abs(b) > 0.3; });
      if (odd.length) notes.push('odd');
      if (!seen) notes.push('obs');
      if (notes.length) { setCheck({ thenNext, notes, soonMin: gapMin < 15 ? Math.round(gapMin) : undefined, odd: odd.map((f) => `${f.label} ${vals[f.key]} (last ${start[f.key]})`) }); return; }
    }
    gate(`Save reading ${m.code}`, async (who) => {
    setSaving(true); try {   // online-only: a refused / offline save throws; the button must come back
    const payload: Record<string, unknown> = { reading_id: uuid(), signed_by: who.id, machine_id: m.id, record_type: type, taken_at: at.toISOString(), remark: null, observation: seen, obs_tags: tags, ...(growing ? planPayload(plan, at.getTime()) : {}), photos };
    for (const f of ALL) payload[f.key] = vals[f.key] === '' ? null : Number(vals[f.key]);
    // one card for the reading and its defect report: what was saved and everything important marked with it
    await act('reading.add', payload, person.id, undefined, null);
    const dp = withDefect ? defectPayload(held, defect) : null;   // the plan is saved with the reading
    if (dp) await act('defect.report', dp, person.id, undefined, null, { draft: DK });
    announce(readingAck({ code: m.code, reading: payload, changed: changedKeys.length, defect: dp }));
    if (thenNext && next) goNext(next.code); else if (next) setSaved(who.id !== person.personId ? who.name : ''); else done();
    } finally { setSaving(false); }
    }, () => setCheck(null));
  };
  // the check card's fix buttons: close it and go to the box that needs it
  const fixNote = (k: Note) => { setCheck(null); setTimeout(() => {
    if (k === 'same' || k === 'odd') { setManual(true); setTimeout(() => refs.current[MAIN[0].key]?.focus(), 0); }
    else if (k === 'photos') obsRef.current?.closest('section')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    else setTags(okTags()); }, 0); };
  // a tick that names a defect also marks it in the defect report below, as the quick defect chips did
  const setSeen = (next: string[]) => { setDefect((d) => { const x = { ...d.defects }, pc = { ...d.pieces }; for (const q of quick()) { const was = tags.includes(q.tag), is = next.includes(q.tag); if (is && !was && !x[q.defect] && !(q.defect in pc)) x[q.defect] = 1; if (was && !is) { delete x[q.defect]; delete pc[q.defect]; } } return { ...d, defects: x, pieces: pc }; }); setTags(next); };
  const order = open.map((f) => f.key);
  const withNext = !!next && type === 'hourly';

  const focusNext = (key: string) => { const i = order.indexOf(key); const nk = i >= 0 ? order[i + 1] : undefined; if (nk) refs.current[nk]?.focus(); else refs.current[key]?.blur(); };
  const tile = (f: F, small = false) => (
    <ValueTile key={f.key} ref={(el) => { refs.current[f.key] = el; }} label={f.label} unit={f.unit} value={vals[f.key]} last={start[f.key]} muted={f.set} small={small}
      lastField={order[order.length - 1] === f.key} missing={need.keys.includes(f.key) && (vals[f.key] === '' || Number.isNaN(Number(vals[f.key])))} onChange={(x) => { if (liveMode) setMine((l) => (l.includes(f.key) ? l : [...l, f.key])); else setOwn(true); setV((s) => ({ ...s, [f.key]: x })); }} onEnter={() => focusNext(f.key)} />);

  // let go a moment after the last box: a tap on Save must land before anything folds
  const inBox = (el: EventTarget | null) => el instanceof HTMLElement && el.matches('input:not([type="file"]), textarea');
  const hold = (e: FocusEvent) => { if (!inBox(e.target)) return; clearTimeout(release.current); setKept((k) => k ?? fill); };
  const letGo = (e: FocusEvent) => { if (inBox(e.relatedTarget) && e.currentTarget.contains(e.relatedTarget as Node)) return; clearTimeout(release.current); release.current = setTimeout(() => setKept(null), 600); };

  return (
    <div className="space-y-4" onFocus={hold} onBlur={letGo}>
      <div className="flex items-center gap-3 rounded-2xl bg-white p-3 shadow-sm ring-1 ring-slate-900/5">
        <div className="min-w-0 flex-1 text-sm">
          {/* owner 10-12-2026: the run name stands out, with the pieces, moly and batch that are running */}
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 font-semibold text-slate-900">{m.cycle ? <>
            <span className="flex min-w-0 text-base"><BatchName machine={m.code} run={batchTag(m.batch, m.code)?.run ?? m.cycle.run_no} asTitle /></span>
            <span><span className="tabular-nums">{hhmm(((when && sheetTime(when)) || new Date()).getTime() / 3_600_000 - new Date(m.cycle.start_at).getTime() / 3_600_000)}</span> hrs</span></> : type === 'pre_process' ? 'Before start' : 'Not running'}</p>
          <p className="truncate text-slate-500">Last reading {m.last_reading ? `${fmtHours(hoursSince(m.last_reading.taken_at))} ago` : '—'}</p>
        </div>
        {askTime || when
          ? <label className="flex shrink-0 items-center gap-1 text-sm font-medium">
              <input type="time" className="h-11 rounded-xl border border-slate-300 bg-white px-2 text-base" value={when} onChange={(e) => setWhen(e.target.value)} aria-label="Reading time" />
              {when && <button className="h-11 px-2 text-slate-500 underline" onClick={() => { setWhen(''); setAskTime(false); }}>now</button>}</label>
          : <button onClick={() => setAskTime(true)} className="h-11 shrink-0 rounded-xl px-3 text-sm font-semibold text-slate-700 ring-1 ring-slate-300" aria-label="Now · change time">Time: now</button>}
      </div>
      {askTime && m.cycle && when && sheetTime(when)! < new Date(m.cycle.start_at) && <p className="text-sm font-medium text-red-600" role="alert">That time is before this cycle started.</p>}
      <HandoverCard m={m} />
      {m.cycle && m.batch && <RunDetails m={m} owner={isOwner(person, boot) && !recipeHidden} />}

      {liveMode && <section aria-label="Live parameters" className="surface space-y-2 rounded-2xl p-3">
        <p className="text-sm font-semibold text-slate-700">From the live machine · {liveAge === null ? '' : agoText(liveAge)}<span className="block text-xs font-normal text-slate-500">Saved with this reading. Set points are from the last reading.</span></p>
        <dl className="grid grid-cols-3 gap-2">{fields.filter((f) => !open.includes(f) && vals[f.key] !== '').map((f) => <div key={f.key}>
          <dt className="text-[11px] leading-tight text-slate-500">{f.label}</dt>
          <dd className="font-semibold tabular-nums text-slate-900">{vals[f.key]}{f.unit && <span className="ml-0.5 text-xs font-normal text-slate-500">{f.unit}</span>}</dd></div>)}</dl>
        <button type="button" onClick={() => setManual(true)} className="min-h-11 text-sm font-semibold text-slate-700 underline">Enter manually</button>
      </section>}
      {stopped && <p className="rounded-xl bg-amber-50 px-3 py-2 text-sm font-medium text-amber-900" role="status">Live data stopped ({liveAge === null ? 'no reading' : agoText(liveAge)}). Check each value before you save.</p>}
      {(manual || own || mine.length > 0) && liveAge !== null && liveAge < 10 && <button type="button" onClick={() => { setManual(false); setOwn(false); setMine([]); setKept(null); }} className="min-h-11 text-sm font-semibold text-slate-700 underline">Use live values again</button>}

      {/* same layout as the Running Sheet: Temp · Power · RP, then Chamber Set | Act., Plenum Set | Act. */}
      {liveMode ? open.length > 0 && <div className="grid grid-cols-2 gap-2">{open.map((f) => tile(f))}</div> : <>
        <div className="grid grid-cols-3 gap-2">{MAIN.slice(0, 3).map((f) => tile(f, true))}</div>
        <div className="grid grid-cols-2 gap-2">{[...MAIN.slice(3), H2].map((f) => tile(f))}</div>
        {more && <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">{MORE.map((f) => tile(f))}</div>}
      </>}
      {MORE.length > 0 && <button data-keep-kb onClick={() => setMore((x) => !x)} className="text-sm font-medium text-slate-500 underline">{more ? 'Show fewer' : `More values (${MORE.length})`}</button>}

      {/* owner 14-12-2026: with every reading the operator can write what he observes and the plan (continue, shut after X h …);
          a defect is reported on its own page, only when one is found */}
      <section aria-label="Observation" className="space-y-2 rounded-2xl bg-white p-3 shadow-sm ring-1 ring-slate-900/5">
        <h3 className="font-semibold">What do you see?</h3>
        <div data-keep-kb><ObsPicker value={tags} onChange={setSeen} /></div>
        <textarea ref={obsRef} className="min-h-12 w-full rounded-xl border border-slate-300 p-3" rows={1} placeholder="Anything else (optional)"
          aria-label="Your observation" value={obs} onChange={(e) => setObs(e.target.value)} />
        <PhotoInput label={`Photos inside the machine · ${photos.length} of 3${type === 'hourly' ? ' needed' : ''}`} kind="reading" value={photos} onChange={setPhotos} compact many />
        <p className="text-xs text-slate-600">Take them in this order: 1 Plasma · 2 Seeds · 3 Screen.</p>
        {need.photos && photos.length < 3 && <p className="text-sm font-medium text-red-700" role="alert">Take {3 - photos.length} more photo{3 - photos.length > 1 ? 's' : ''}: a reading needs 3 photos inside the machine.</p>}
      </section>
      {growing && <PlanPicker m={m} value={plan} onChange={(p) => { setPlan(p); setPlanErr(''); }} />}
      {planErr && <p className="text-sm font-medium text-red-700" role="alert">{planErr}</p>}
      {m.state === 'operational' && <section aria-label="Defect" className={defectOpen ? 'space-y-3 rounded-2xl p-3 ring-1 ring-inset ring-red-500/30' : ''}>
        <button type="button" aria-expanded={defectOpen} onClick={() => setDefectOpen((x) => !x)}
          className="flex h-12 w-full items-center justify-center gap-2 rounded-xl text-base font-semibold text-red-700 ring-1 ring-inset ring-red-500/30">
          ⚠ {defectOpen ? 'Defect report (saved with this reading)' : attached ? 'Defect report' : 'Found a defect? Report it'}<span aria-hidden>{defectOpen ? '▴' : '▾'}</span></button>
        {attached && !defectOpen && <p className="mt-1.5 rounded-lg bg-red-500/10 px-3 py-1.5 text-sm font-medium text-red-800" role="status">Defect attached: {names.join(', ') || 'note'} · will save with reading</p>}
        {defectOpen && <>
          <DefectFields m={held} value={defect} onChange={setDefect} />
          {defectErr && <p className="text-sm font-medium text-red-700" role="alert">{defectErr}</p>}
          <button type="button" onClick={() => { setDefect(NO_DEFECT); setDefectOpen(false); }} className="h-11 w-full text-sm font-semibold text-slate-600 underline">Remove defect report</button>
        </>}
      </section>}

      {check ? (
        <div className="rounded-2xl border-2 border-amber-400 bg-amber-50 p-4" role="alert">
          <p className="mb-2 font-semibold text-amber-900">Before you save {m.code}</p>
          <ul className="mb-3 space-y-2">{check.notes.map((k) => {
            const [text, label] = k === 'same' ? ['Nothing changed since the last reading.', 'Change values']
              : k === 'soon' ? [`${m.code} already has a reading from ${check.soonMin ? `${check.soonMin} min` : 'less than a minute'} ago.`, null]
              : k === 'photos' ? [`${photos.length} of 3 photos. A good reading has 3 photos inside the machine.`, 'Add photos']
              : k === 'odd' ? [`Check: ${check.odd?.join(', ')}. Very different from the last reading.`, 'Change values']
              : ['Nothing ticked under “What do you see?”.', okTags().length ? 'All okay' : null];
            return <li key={k} className="flex items-center gap-2 rounded-xl bg-white p-2.5">
              <span className="min-w-0 flex-1 text-sm text-slate-800">{text}</span>
              {label && <button type="button" onClick={() => fixNote(k)} className="h-10 shrink-0 rounded-lg px-3 text-sm font-semibold text-amber-900 ring-1 ring-inset ring-amber-500">{label}</button>}</li>; })}</ul>
          <div className="flex gap-2">
            <button disabled={saving} onClick={() => void save(check.thenNext, true)} className="h-12 flex-1 rounded-xl bg-amber-700 font-semibold text-white"><Swap on={saving} busy="Saving…">Save anyway</Swap></button>
            <button onClick={() => setCheck(null)} className="h-12 flex-1 rounded-xl border border-amber-500 bg-white font-semibold">Go back</button>
          </div>
        </div>
      ) : (
        <div className="space-y-2">
          {(() => { const left = [...MAIN, H2].filter((f) => need.keys.includes(f.key) && (vals[f.key] === '' || Number.isNaN(Number(vals[f.key])))).map((f) => f.label);
            const ph = need.photos && photos.length < 3;
            return left.length || ph ? <p className="rounded-xl bg-red-50 p-3 text-sm font-medium text-red-800" role="alert">
              To save, fill in: {[...left, ...(ph ? [`${3 - photos.length} more photo${3 - photos.length > 1 ? 's' : ''}`] : [])].join(', ')}</p> : null; })()}
          <button disabled={saving} onClick={() => void save(withNext)} className="flex h-16 w-full items-center justify-between rounded-2xl btn-liquid px-5 text-left text-lg font-semibold disabled:opacity-50">
            <span>{withNext ? `Save & next: ${next!.code}` : 'Save reading'}{attached ? ' + 1 defect' : ''}<span className="block text-xs font-normal text-slate-300">{liveMode ? 'with the live values' : changedKeys.length ? `${changedKeys.length} changed` : 'nothing changed yet'}</span></span>
            {saving ? <Spinner size={22} current /> : <span aria-hidden>{withNext ? '→' : '✓'}</span>}</button>
          {withNext && <button disabled={saving} onClick={() => void save(false)} className="h-12 w-full rounded-xl text-sm font-semibold text-slate-600"><Swap on={saving} busy="Saving…">Save only</Swap></button>}
        </div>)}

      {m.state === 'operational' && can('floor.end_cycle') && (
        <button onClick={goEnd} className="press mt-2 flex h-12 w-full items-center justify-center rounded-xl bg-red-500/10 text-base font-semibold text-red-700 ring-1 ring-inset ring-red-500/25">Shut down this cycle</button>)}

      {pinEl}
    </div>
  );
}

/** what is running (owner 10-12-2026): batch, cycle, pieces, weight, moly, recipe and start, so the operator sees it while reading */
function RunDetails({ m, owner }: { m: Machine; owner: boolean }) {
  const b = m.batch!; const c = m.cycle!;
  const n = (v: number | null | undefined, d = 2) => (v == null ? null : String(Number(Number(v).toFixed(d))));
  const items: [string, string | null][] = [
    ['Batch', b.batch_no], ['Cycle', `${c.cycle_no}${c.input_type === 'chocolate' ? ' · chocolate' : ''}`],
    ['Pieces', b.total_pieces ? `${b.total_pieces} pcs` : null], ['Weight in', Number(c.weight_entering || b.total_weight) > 0 ? `${n(c.weight_entering || b.total_weight)} ct` : null],
    ['Seed size', b.seed_size ? `${n(b.seed_size)} mm${b.holder_size ? ` · holder ${n(b.holder_size)} mm` : ''}` : null],
    // each moly by kind and size, top (the bigger one) first, not its number; batches made before 09-12-2026 saved them top first, later ones bottom first (owner 10-12-2026): "Top: Flat Ø 80 × 4 · Bottom: Groove Ø 64 × 4 · G45"
    ['Moly', b.molies?.length ? [...b.molies].sort((p, q) => Number(q.diameter ?? 0) - Number(p.diameter ?? 0)).map((x, i, all) => `${i === 0 ? 'Top' : i === all.length - 1 ? 'Bottom' : 'Middle'}: ${kindName({ id: '', ...x })} Ø ${sizeOf({ id: '', ...x })}`).join(' · ')
      : b.moly_stacking_text || 'not recorded'], ['Recipe', owner ? b.recipe : null],   // the recipe is the Owner's only (28-12-2026)
   
    ['Started', new Date(c.start_at).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' })]];
  return (
    <section aria-label="Running batch" className="rounded-2xl bg-white p-3 shadow-sm ring-1 ring-slate-900/5">
      <dl className="grid grid-cols-3 gap-x-3 gap-y-1.5 text-sm sm:grid-cols-4">
        {items.filter(([, v]) => v).map(([k, v]) => <div key={k} className={k === 'Moly' ? 'col-span-3 sm:col-span-2' : k === 'Started' ? 'col-span-2' : ''}><dt className="text-[11px] leading-tight text-slate-500">{k}</dt><dd className={`font-semibold ${v === 'not recorded' ? 'font-normal text-slate-500' : 'text-slate-900'}`}>{v}</dd></div>)}
      </dl>
    </section>);
}
