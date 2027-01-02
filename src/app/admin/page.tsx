'use client';
import OwnerLooks, { useIsOwner } from '@/components/OwnerLooks';
import Sheet from '@/components/ui/Sheet';
import HistoryBench from '@/components/HistoryBench';
import { loginProblem, isMobile } from '@/lib/login';
import { useNumKeys } from '@/lib/numkeys';
import { announce } from '@/lib/saved';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useKept } from '@/lib/keep';
import UtilityForms from '@/components/admin/UtilityForms';
import ShutdownReasons from '@/components/admin/ShutdownReasons';
import DefectTypes from '@/components/admin/DefectTypes';
import Observations from '@/components/admin/Observations';
import { Loading, Page, Tabs, Swap } from '@/components/ui';
import { roleLabel } from '@/components/PersonPicker';
import { useSession, type Role } from '@/lib/session';
import { supabase } from '@/lib/supabase';
import { type Shift, SHIFT_LABEL, SHIFTS } from '@/lib/shift';

interface Site { id: string; code: string; name: string; active: boolean }
interface Area { id: string; site_id: string; name: string }
interface Person { id: string; name: string; role: Role; home_site_id: string | null; active: boolean; is_owner?: boolean; shift?: Shift | null }
interface Device { id: string; label: string; site_id: string; kind: string; last_seen_at: string | null; active: boolean; mode: 'personal' | 'shared'; area: Area_ | null; person_id: string | null; roles: string[] }
type Area_ = 'lab' | 'laser' | 'polish' | 'admin' | 'owner';
interface Machine { id: string; code: string; site_id: string; capacity_kw: number | null; area_id: string | null }
const ROLES: Role[] = ['operator', 'supervisor', 'laser', 'polish', 'viewer', 'admin'];
const input = 'h-12 w-full rounded-xl border border-slate-300 px-3';
const btn = 'h-12 rounded-xl btn-liquid px-5 font-semibold disabled:opacity-50';
const TABS = ['people', 'machines', 'devices', 'parties', 'utilities', 'reasons', 'observations', 'defects', 'import'] as const;
type Tab = (typeof TABS)[number];
const tabName = (t: Tab) => (t === 'reasons' ? 'Shutdown reasons' : t === 'defects' ? 'Defect types' : t[0].toUpperCase() + t.slice(1));

export default function Admin() {
  const { refreshBoot, can } = useSession(); const looks = useIsOwner();
  const [tab, setTab] = useKept<Tab>('admin.tab', 'people');
  const [sites, setSites] = useState<Site[]>([]); const [areas, setAreas] = useState<Area[]>([]);
  const [people, setPeople] = useState<Person[]>([]); const [devices, setDevices] = useState<Device[]>([]); const [machines, setMachines] = useState<Machine[]>([]);
  const [msg, setMsg] = useState<string | null>(null);
  const load = useCallback(async () => {
    const sb = supabase();
    const [s, a, p, d, m] = await Promise.all([
      sb.from('sites').select('id, code, name, active').order('code'),
      sb.from('areas').select('id, site_id, name').order('sort_order'),
      sb.from('people').select('id, name, role, home_site_id, active, is_owner, shift').is('deleted_at', null).order('name'),
      sb.from('devices').select('id, label, site_id, kind, last_seen_at, active, mode, area, person_id, roles').is('deleted_at', null).order('label'),
      sb.from('machines').select('id, code, site_id, capacity_kw, area_id').order('code'),
    ]);
    setSites(s.data ?? []); setAreas(a.data ?? []); setPeople((p.data ?? []) as Person[]); setDevices((d.data ?? []) as Device[]); setMachines(m.data ?? []);
    // say it when a list cannot be read, instead of an empty page (owner 09-12-2026: People was empty, no "Make owner")
    const failed = ([['people', p], ['devices', d], ['machines', m], ['sites', s]] as const).filter(([, r]) => r.error).map(([n]) => n);
    if (failed.length) setMsg(`Could not load ${failed.join(', ')}. Check the internet and open Admin again.`);
  }, []);
  useEffect(() => { void load(); }, [load]);
  // ?tab=machines etc. (from the admin desk, owner 08-12-2026)
  useEffect(() => { const t = new URLSearchParams(window.location.search).get('tab'); if (t && (TABS as readonly string[]).includes(t)) setTab(t as Tab); }, []);
  if (!can('admin.manage')) return <p className="p-6">Admin only.</p>;
  const siteName = (id: string | null) => sites.find((s) => s.id === id)?.name ?? '—';
  const done = async (m: string, level: 'big' | 'small' = 'big') => { setMsg(m); announce(level === 'big' ? { level, title: 'Saved', sub: m } : { level, title: m }); await load(); await refreshBoot(); };

  return (
    <Page title="Admin" back="/more" wide>
      <Tabs value={tab} onChange={(t) => { setTab(t); setMsg(null); }} items={TABS.map((t) => [t, tabName(t)] as [Tab, string])} />
      {msg && <p className="mb-3 rounded-xl bg-emerald-50 p-3 text-emerald-900" role="status">{msg}</p>}

      {tab === 'people' && <People sites={sites} people={people} devices={devices} siteName={siteName} done={done} setMsg={setMsg} />}
      {tab === 'machines' && <Machines sites={sites} areas={areas} machines={machines} siteName={siteName} done={done} setMsg={setMsg} />}
      {tab === 'devices' && <Devices sites={sites} devices={devices} people={people} siteName={siteName} done={done} setMsg={setMsg} />}
      {tab === 'parties' && <Parties done={done} setMsg={setMsg} />}
      {tab === 'utilities' && (looks ? <OwnerLooks what="Reading forms" /> : <UtilityForms setMsg={setMsg} />)}
      {tab === 'reasons' && (looks ? <OwnerLooks what="Shutdown reasons" /> : <ShutdownReasons done={done} setMsg={setMsg} />)}
      {tab === 'observations' && <Observations done={done} />}
      {tab === 'defects' && <DefectTypes done={done} />}
      {tab === 'import' && <><HistoryBench />
        <details className="mt-4"><summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold text-slate-700">Kodllin import report</summary><ImportReport /></details></>}
    </Page>
  );
}

type Done = (m: string, level?: 'big' | 'small') => Promise<void>;
function People({ sites, people, devices, siteName, done, setMsg }: { sites: Site[]; people: Person[]; devices: Device[]; siteName: (id: string | null) => string; done: Done; setMsg: (m: string) => void }) {
  // shifts and new rights are the Owner's (0213); an Admin may only take a right away. With no Owner yet, the Admin does both.
  const { boot, person } = useSession(); const ownerView = !!boot?.people.find((x) => x.id === person?.personId)?.owner;
  const [name, setName] = useState(''); const [role, setRole] = useState<Role>('operator'); const [site, setSite] = useState('');
  const noOwner = !people.some((p) => p.is_owner && p.active); const mayTouch = (p: Person) => ownerView || !p.is_owner;   // 0210
  const ownerMay = ownerView || noOwner;   // 0213
  useEffect(() => { if (!site && sites[0]) setSite(sites[0].id); }, [sites, site]);
  return (
    <>
      <form className="mb-5 space-y-2 rounded-2xl bg-white p-4 shadow-sm" onSubmit={async (e) => {
        e.preventDefault();
        const { error } = await supabase().rpc('admin_person_add', { p_name: name.trim(), p_role: role, p_site: site });
        if (error) setMsg(error.message); else { setName(''); await done(`${name.trim()} added. They set their own PIN the first time they tap their name.`); }
      }}>
        <h2 className="font-bold">Add person</h2>
        <input className={input} placeholder="Name" required value={name} onChange={(e) => setName(e.target.value)} />
        <div className="grid grid-cols-2 gap-2">
          <select className={input} value={role} onChange={(e) => setRole(e.target.value as Role)}>{ROLES.map((r) => <option key={r} value={r}>{roleLabel[r] ?? r}</option>)}</select>
          <select className={input} value={site} onChange={(e) => setSite(e.target.value)}>{sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
        </div>
        <button disabled={!site} className={btn}>Add</button>
      </form>
      <ul className="divide-y divide-slate-100 rounded-2xl bg-white shadow-sm" aria-label="People">
        {people.filter((p) => p.active).map((p) => (
          <li key={p.id} className="flex flex-wrap items-center gap-2 p-3">
            <div className="mr-auto min-w-[9rem] basis-full sm:basis-auto"><div className="font-semibold">{p.name}{p.is_owner && <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800">Owner</span>}</div><div className="text-xs text-slate-500">{roleLabel[p.role] ?? p.role} · {siteName(p.home_site_id)}</div></div>
            <label className="flex min-h-12 items-center gap-2 text-sm text-slate-600">Shift
              <select className="h-12 rounded-xl border border-slate-300 bg-white px-2 text-slate-900 disabled:opacity-60" aria-label={`${p.name} shift`} value={p.shift ?? 'both'} disabled={!ownerMay}
                onChange={async (e) => {
                  const v = e.target.value as Shift; const { error } = await supabase().rpc('person_set_shift', { p_person: p.id, p_shift: v });
                  if (error) setMsg(error.message); else await done(`${p.name}: ${SHIFT_LABEL[v]} shift.`, 'small');
                }}>{SHIFTS.map((x) => <option key={x} value={x}>{SHIFT_LABEL[x]}{x === 'day' ? ' · 08–20' : x === 'night' ? ' · 20–08' : ''}</option>)}</select></label>
            {p.role === 'admin' && (ownerView || noOwner) && <button className="min-h-12 rounded-xl border border-slate-300 px-3 text-sm" aria-pressed={!!p.is_owner} onClick={async () => {
              const { error } = await supabase().rpc('admin_set_owner', { p_person: p.id, p_owner: !p.is_owner });
              if (error) setMsg(error.message); else await done(p.is_owner ? `${p.name} is no longer the owner.` : `${p.name} is the owner: the app opens the owner screen for them.`);
            }}>{p.is_owner ? 'Not owner' : 'Make owner'}</button>}
            <RightsButton person={p} mayGive={ownerMay} done={done} setMsg={setMsg} />
            {mayTouch(p) && <><button className="min-h-12 rounded-xl border border-slate-300 px-3 text-sm" onClick={async () => {
              const nn = window.prompt('New name', p.name)?.trim(); if (!nn || nn === p.name) return;
              const { error } = await supabase().rpc('admin_person_set', { p_person: p.id, p_name: nn });
              if (error) setMsg(error.message); else await done(`Renamed to ${nn}.`);
            }}>Rename</button>
            <button className="min-h-12 rounded-xl border border-slate-300 px-3 text-sm" onClick={async () => {
              const { error } = await supabase().rpc('reset_person_pin', { p_person_id: p.id });
              if (error) setMsg(error.message); else await done(`PIN cleared for ${p.name}. They choose a new one next time.`);
            }}>Reset PIN</button></>}
            {!p.is_owner && <button className="min-h-12 rounded-xl border border-red-200 px-3 text-sm text-red-800" onClick={async () => {
              if (!window.confirm(`Switch off ${p.name}? They can no longer sign in. Their history stays.`)) return;
              const { error } = await supabase().rpc('admin_person_set', { p_person: p.id, p_active: false });
              if (error) setMsg(error.message); else await done(`${p.name} is switched off.`);
            }}>Switch off</button>}
          </li>
        ))}
      </ul>
      <ShiftLog people={people} />
      {people.some((p) => !p.active) && (
        <details className="mt-4 rounded-2xl bg-white shadow-sm">
          <summary className="min-h-12 cursor-pointer p-3 font-semibold text-slate-600">Switched off ({people.filter((p) => !p.active).length}) · cannot sign in, history kept</summary>
          <ul className="divide-y divide-slate-100 border-t border-slate-100" aria-label="Switched off people">
            {people.filter((p) => !p.active).map((p) => (
              <li key={p.id} className="flex items-center gap-3 p-3 text-slate-500">
                <div className="mr-auto"><div className="font-semibold">{p.name}</div><div className="text-xs">{roleLabel[p.role] ?? p.role} · {siteName(p.home_site_id)} · switched off</div></div>
                <button className="min-h-12 rounded-xl border border-slate-300 px-3 text-sm text-slate-800" onClick={async () => {
                  const { error } = await supabase().rpc('admin_person_set', { p_person: p.id, p_active: true });
                  if (error) setMsg(error.message); else await done(`${p.name} is switched on again.`);
                }}>Switch on</button>
                <button className="min-h-12 rounded-xl px-2 text-sm font-semibold text-red-700 underline" onClick={async () => {
                  const own = devices.filter((d) => d.person_id === p.id);
                  if (own.length) return setMsg(`${p.name} still has a personal device (${own.map((d) => d.label).join(', ')}). Remove it or set it up for someone else first.`);
                  if (!window.confirm(`Remove ${p.name} from the list for good? Their name stays on everything they recorded. This cannot be undone.`)) return;
                  const { error } = await supabase().rpc('admin_person_set', { p_person: p.id, p_remove: true });
                  if (error) setMsg(error.message); else await done(`${p.name} is removed. Their history stays.`);
                }}>Remove</button>
              </li>
            ))}
          </ul>
        </details>
      )}
    </>
  );
}

/** who changed whose shift (shift_changes, 0148): the last 30, loaded when opened */
function ShiftLog({ people }: { people: Person[] }) {
  const [rows, setRows] = useState<{ id: string; person_id: string; old_shift: Shift | null; new_shift: Shift; changed_by: string | null; changed_at: string }[] | null>(null);
  const nm = (id: string | null) => people.find((p) => p.id === id)?.name ?? '—';
  return (
    <details className="mt-4 rounded-2xl bg-white shadow-sm" onToggle={(e) => { if ((e.target as HTMLDetailsElement).open && !rows)
      void supabase().from('shift_changes').select('id, person_id, old_shift, new_shift, changed_by, changed_at').order('changed_at', { ascending: false }).limit(30).then(({ data }) => setRows((data ?? []) as NonNullable<typeof rows>)); }}>
      <summary className="min-h-12 cursor-pointer p-3 font-semibold text-slate-600">Shift changes · Day 08:00–20:00 · Night 20:00–08:00 IST</summary>
      <ul className="divide-y divide-slate-100 border-t border-slate-100 text-sm" aria-label="Shift changes">
        {rows === null ? <li className="p-3"><Loading text="Loading shift changes" inline /></li> : !rows.length ? <li className="p-3 text-slate-500">No shift changes yet.</li>
          : rows.map((r) => <li key={r.id} className="p-3"><b>{nm(r.person_id)}</b>: {r.old_shift ? SHIFT_LABEL[r.old_shift] : '—'} → {SHIFT_LABEL[r.new_shift]}
            <span className="block text-xs text-slate-500">by {nm(r.changed_by)} · {new Date(r.changed_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', hour: 'numeric', minute: '2-digit' })}</span></li>)}
      </ul>
    </details>);
}

function Machines({ sites, areas, machines, siteName, done, setMsg }: { sites: Site[]; areas: Area[]; machines: Machine[]; siteName: (id: string | null) => string; done: Done; setMsg: (m: string) => void }) {
  const nk = useNumKeys();
  const [site, setSite] = useState(''); const [code, setCode] = useState(''); const [kw, setKw] = useState('12'); const [area, setArea] = useState('');
  useEffect(() => { if (!site && sites[0]) setSite(sites[0].id); }, [sites, site]);
  useEffect(() => { if (site) void supabase().rpc('suggest_machine_code', { p_site_id: site }).then(({ data }) => setCode((data as string) ?? '')); }, [site, machines.length]);
  return (
    <>
      <form className="mb-5 space-y-2 rounded-2xl bg-white p-4 shadow-sm" onSubmit={async (e) => {
        e.preventDefault();
        const { error } = await supabase().from('machines').insert({ site_id: site, code: code.trim().toUpperCase(), capacity_kw: Number(kw) || null, area_id: area || null,
          sort_order: machines.length });
        if (error) setMsg(error.message.includes('duplicate') ? `${code} already exists` : error.message); else await done(`${code} added. It appears on the machine board.`);
      }}>
        <h2 className="font-bold">Add machine</h2>
        <div className="grid grid-cols-2 gap-2">
          <select className={input} value={site} onChange={(e) => { setSite(e.target.value); setArea(''); }}>{sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
          <select className={input} value={area} onChange={(e) => setArea(e.target.value)}>
            <option value="">No area</option>{areas.filter((a) => a.site_id === site).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
          <input className={input} required value={code} onChange={(e) => setCode(e.target.value)} aria-label="Machine code" />
          <input className={input} {...nk} value={kw} onChange={(e) => setKw(e.target.value)} aria-label="Capacity kW" placeholder="kW" />
        </div>
        <p className="text-xs text-slate-500">Code is suggested from the site&apos;s prefix (Sachin prefix still to be decided; can be changed per site).</p>
        <button disabled={!site || !code} className={btn}>Add machine</button>
      </form>
      <p className="mb-2 text-sm text-slate-600">{machines.length} machines: {sites.map((s) => `${siteName(s.id)} ${machines.filter((m) => m.site_id === s.id).length}`).join(' · ')}</p>
      <ul className="divide-y divide-slate-100 rounded-2xl bg-white shadow-sm">
        {[...machines].sort((a, b) => a.code.localeCompare(b.code, 'en', { numeric: true })).map((m) => <MachineRow key={m.id} m={m} areas={areas.filter((a) => a.site_id === m.site_id)} done={done} setMsg={setMsg} />)}
      </ul>
    </>
  );
}

function RightsButton({ person, mayGive, done, setMsg }: { person: Person; /** 0213: only the Owner gives a right */ mayGive: boolean; done: Done; setMsg: (m: string) => void }) {
  const [open, setOpen] = useState(false);
  const [perms, setPerms] = useState<{ code: string; label: string; grp: string }[]>([]);
  const [roleSet, setRoleSet] = useState<Set<string>>(new Set()); const [over, setOver] = useState<Record<string, boolean>>({});
  const load = useCallback(async () => {
    const sb = supabase();
    const [a, b, c] = await Promise.all([sb.from('permissions').select('code, label, grp').order('sort_order'),
      sb.from('role_permissions').select('code').eq('role', person.role), sb.from('person_permissions').select('code, allowed').eq('person_id', person.id)]);
    setPerms(a.data ?? []); setRoleSet(new Set((b.data ?? []).map((x) => x.code))); setOver(Object.fromEntries((c.data ?? []).map((x) => [x.code, x.allowed])));
  }, [person.id, person.role]);
  useEffect(() => { if (open) void load(); }, [open, load]);
  const setRight = async (code: string, allowed: boolean | null) => {
    const { error } = await supabase().rpc('set_person_permission', { p_person: person.id, p_code: code, p_allowed: allowed });
    if (error) setMsg(error.message); else { await load(); await done(`Rights updated for ${person.name}`, 'small'); }
  };
  if (person.role === 'admin') return null;
  return (<>
    <button className="min-h-12 rounded-xl border border-slate-300 px-3 text-sm" onClick={() => setOpen(true)}>Rights</button>
    {open && <Sheet label={`Rights · ${person.name}`} title={`Rights · ${person.name} (${roleLabel[person.role] ?? person.role})`} close={() => setOpen(false)}>
      <div>
        <p className="mb-3 text-xs text-slate-500">Grey = from the role. Tap to switch a right on or off just for this person; &ldquo;reset&rdquo; goes back to the role.{!mayGive && ' Only the Owner can give a right; you can take one away.'}</p>
        {[...new Set(perms.map((x) => x.grp))].map((g) => (
          <div key={g} className="mb-3"><div className="mb-1 text-xs font-semibold text-slate-600">{g}</div>
            {perms.filter((x) => x.grp === g).map((x) => {
              const hasOver = x.code in over; const on = hasOver ? over[x.code] : roleSet.has(x.code);
              return (
                <div key={x.code} className="flex min-h-12 items-center gap-2 border-b border-slate-100">
                  <button onClick={() => void setRight(x.code, !on)} disabled={!on && !mayGive} aria-label={`${x.label}: ${on ? 'on' : 'off'}`}
                    className={`h-8 w-14 shrink-0 rounded-full p-1 transition disabled:opacity-40 ${on ? (hasOver ? 'bg-emerald-600' : 'bg-emerald-300') : (hasOver ? 'bg-red-500' : 'bg-slate-300')}`}>
                    <span className={`block h-6 w-6 rounded-full bg-white transition ${on ? 'translate-x-6' : ''}`} /></button>
                  <span className="flex-1 text-sm">{x.label}</span>
                  {hasOver && (mayGive || over[x.code] || !roleSet.has(x.code)) && <button className="text-xs text-slate-900 underline" onClick={() => void setRight(x.code, null)}>reset</button>}
                </div>);
            })}
          </div>))}
      </div>
    </Sheet>}
  </>);
}

function ImportReport() {
  const [run, setRun] = useState<{ id: number; started_at: string; finished_at: string | null; source: string; summary: { counts: Record<string, number>; expected: Record<string, number> } | null } | null>(null);
  const [rows, setRows] = useState<{ entity: string; label: string | null; field: string; kodllin_value: string | null; new_value: string | null; note: string | null }[]>([]);
  const [filter, setFilter] = useKept('admin.import.filter', 'all');
  useEffect(() => { void (async () => {
    const { data: r } = await supabase().from('import_runs').select('id, started_at, finished_at, source, summary').not('finished_at', 'is', null).order('id', { ascending: false }).limit(1).maybeSingle();
    setRun(r);
    if (r) { const { data } = await supabase().from('import_mismatches').select('entity, label, field, kodllin_value, new_value, note').eq('run_id', r.id).order('field').limit(2000); setRows(data ?? []); }
  })(); }, []);
  if (!run) return <p className="text-slate-600">No Kodllin import yet.</p>;
  const groups = rows.reduce<Record<string, number>>((m, r) => ({ ...m, [`${r.field}: ${r.note ?? ''}`]: (m[`${r.field}: ${r.note ?? ''}`] ?? 0) + 1 }), {});
  const shown = filter === 'all' ? rows : rows.filter((r) => `${r.field}: ${r.note ?? ''}` === filter);
  const c = run.summary?.counts ?? {}; const e = run.summary?.expected ?? {};
  return (
    <div className="space-y-3">
      <div className="rounded-2xl bg-white p-4 text-sm shadow-sm">
        <div className="font-bold">Last Kodllin import · run {run.id}</div>
        <div className="text-slate-600">{new Date(run.finished_at ?? run.started_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} · data {run.source}</div>
        <table className="mt-2 w-full"><tbody>
          {[['Purchases', c.purchases, e.purchases], ['Seeds', c.seeds, e.seeds], ['Blocks', c.blocks, e.blocks], ['Chocolates', c.chocolates, e.chocolates], ['Batches', c.batches, e.batches_in_kodllin],
            ['Cycles (from Kodllin cycle history)', c.cycles, null], ['Readings', c.readings, e.readings], ['Checklists', c.checklists, e.checklists], ['Piece history entries', c.history_events, null]].map(([k, a, b]) => (
            <tr key={String(k)} className="border-t border-slate-100"><td className="py-1">{k}</td><td className="text-right font-semibold">{a ?? '—'}</td><td className="text-right text-slate-500">{b != null ? `Kodllin ${b}` : ''}</td></tr>))}
        </tbody></table>
      </div>
      <select className="h-12 w-full rounded-xl border border-slate-300 px-3" value={filter} onChange={(ev) => setFilter(ev.target.value)} aria-label="Filter differences">
        <option value="all">All differences and skipped records ({rows.length})</option>
        {Object.entries(groups).sort((a, b) => b[1] - a[1]).map(([k, n]) => <option key={k} value={k}>{n} · {k}</option>)}
      </select>
      <ul className="max-h-[60dvh] divide-y divide-slate-100 overflow-y-auto rounded-2xl bg-white text-sm shadow-sm">
        {shown.slice(0, 500).map((r, i) => <li key={i} className="p-2"><b>{r.label ?? r.entity}</b> · {r.field}
          {r.kodllin_value != null && <span> · Kodllin {r.kodllin_value} → app {r.new_value}</span>}<span className="block text-xs text-slate-500">{r.note}</span></li>)}
      </ul>
    </div>
  );
}

function Parties({ done, setMsg }: { done: Done; setMsg: (m: string) => void }) {
  type Party = { id: string; name: string; kind: string; mobile: string | null; address: string | null; gstin: string | null; service?: string | null; line2?: string | null };
  const [list, setList] = useState<Party[]>([]); const [open, setOpen] = useState<string | null>(null);
  const [name, setName] = useState(''); const [kind, setKind] = useState('owner'); const [mobile, setMobile] = useState(''); const [service, setService] = useState('');
  const load = useCallback(async () => { const { data } = await supabase().from('parties').select('*').eq('active', true).order('kind').order('name'); setList((data ?? []) as Party[]); }, []);
  useEffect(() => { void load(); }, [load]);
  const KIND: Record<string, string> = { owner: 'Owner (finished pieces)', laser_party: 'Outside laser party', polish_party: 'Outside polish party', supplier: 'Supplier', repair_party: 'Repair / service party', customer: 'Customer' };
  return (
    <>
      <Company done={done} setMsg={setMsg} />
      <form className="mb-5 space-y-2 rounded-2xl bg-white p-4 shadow-sm" onSubmit={async (e) => {
        e.preventDefault();
        const { error } = await supabase().from('parties').insert({ name: name.trim(), kind, mobile: mobile.trim() || null, ...(service ? { service } : {}) });
        if (error) setMsg(error.message); else { setName(''); setMobile(''); setService(''); await load(); await done(`${name.trim()} added.`); }
      }}>
        <h2 className="font-bold">Add party</h2>
        <input className={input} placeholder="Name" required value={name} onChange={(e) => setName(e.target.value)} />
        <div className="grid grid-cols-2 gap-2">
          <select className={input} value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Party type">
            {Object.entries(KIND).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
          <input className={input} placeholder="Mobile" value={mobile} onChange={(e) => setMobile(e.target.value)} />
        </div>
        <ServiceSelect value={service} onChange={setService} />
        <button className={btn}>Add</button>
      </form>
      <ul className="divide-y divide-slate-100 rounded-2xl bg-white shadow-sm">{list.map((p) => (
        <li key={p.id} className="p-3">
          <button type="button" className="w-full text-left" onClick={() => setOpen(open === p.id ? null : p.id)} aria-expanded={open === p.id}>
            <div className="font-semibold">{p.name}</div>
            <div className="text-xs text-slate-500">{KIND[p.kind] ?? p.kind.replace('_', ' ')}{p.service ? ` · ${SERVICE[p.service]}` : ''}{p.mobile ? ` · ${p.mobile}` : ''}{p.gstin ? ` · GSTIN ${p.gstin}` : ''}</div></button>
          {open === p.id && <PartyEdit p={p} done={async (m) => { setOpen(null); await load(); await done(m); }} setMsg={setMsg} />}
        </li>))}</ul>
    </>
  );
}

const SERVICE: Record<string, string> = { gas: 'Gas Refill', repair: 'Repair', both: 'Gas Refill and Repair' };
function ServiceSelect({ value, onChange, label = 'Gas refill or repair' }: { value: string; onChange: (v: string) => void; label?: string }) {
  return <select className={input} value={value} onChange={(e) => onChange(e.target.value)} aria-label={label}>
    <option value="">Type: not for gas refill or repair</option><option value="gas">Type: Gas Refill</option><option value="repair">Type: Repair</option><option value="both">Type: Both</option></select>;
}

/** Type, address, second line, mobile and GSTIN of a party: printed on challans and issue slips. */
function PartyEdit({ p, done, setMsg }: { p: { id: string; name: string; mobile: string | null; address: string | null; gstin: string | null; service?: string | null; line2?: string | null }; done: (m: string) => Promise<void>; setMsg: (m: string) => void }) {
  const [mobile, setMobile] = useState(p.mobile ?? ''); const [address, setAddress] = useState(p.address ?? ''); const [gstin, setGstin] = useState(p.gstin ?? '');
  const [service, setService] = useState(p.service ?? ''); const [line2, setLine2] = useState(p.line2 ?? '');
  return (
    <form className="mt-2 space-y-2" onSubmit={async (e) => {
      e.preventDefault();
      const { error } = await supabase().from('parties').update({ mobile: mobile.trim() || null, address: address.trim() || null, gstin: gstin.trim().toUpperCase() || null, ...(p.service !== undefined ? { service: service || null, line2: line2.trim() || null } : {}) }).eq('id', p.id);
      if (error) setMsg(error.message); else await done(`${p.name} saved.`);
    }}>
      <ServiceSelect value={service} onChange={setService} label={`${p.name} type`} />
      <input className={input} aria-label={`${p.name} second line`} placeholder="Second line under the name (optional)" value={line2} onChange={(e) => setLine2(e.target.value)} />
      <input className={input} aria-label={`${p.name} mobile`} placeholder="Mobile" value={mobile} onChange={(e) => setMobile(e.target.value)} />
      <input className={input} aria-label={`${p.name} address`} placeholder="Address" value={address} onChange={(e) => setAddress(e.target.value)} />
      <input className={input} aria-label={`${p.name} GSTIN`} placeholder="GSTIN" value={gstin} onChange={(e) => setGstin(e.target.value)} />
      <button className={btn}>Save</button>
    </form>);
}

/** The company name, address and GSTIN printed at the top of issue slips. */
function Company({ done, setMsg }: { done: Done; setMsg: (m: string) => void }) {
  // e-mail, contact and who signs stand at the foot of the repair challan (0169)
  type Co = { id: string; legal_name: string; address: string | null; gstin: string | null; email: string | null; phone: string | null; signatory: string | null; signatory_title: string | null };
  const [more, setMore] = useState({ email: '', phone: '', signatory: '', signatory_title: '' });
  const [co, setCo] = useState<Co | null>(null); const [nm, setNm] = useState(''); const [address, setAddress] = useState(''); const [gstin, setGstin] = useState('');
  useEffect(() => { void (async () => {
    const { data: st } = await supabase().from('sites').select('company_id').eq('code', 'MASMA').maybeSingle();
    if (!st?.company_id) return;
    const { data } = await supabase().from('companies').select('*').eq('id', st.company_id).maybeSingle();
    if (data) { setCo(data as Co); setNm(data.legal_name ?? ''); setAddress(data.address ?? ''); setGstin(data.gstin ?? ''); setMore({ email: data.email ?? '', phone: data.phone ?? '', signatory: data.signatory ?? '', signatory_title: data.signatory_title ?? '' }); }
  })(); }, []);
  if (!co) return null;
  return (
    <form className="mb-5 space-y-2 rounded-2xl bg-white p-4 shadow-sm" onSubmit={async (e) => {
      e.preventDefault();
      const { error } = await supabase().from('companies').update({ legal_name: nm.trim() || co.legal_name, address: address.trim() || null, gstin: gstin.trim().toUpperCase() || null, ...Object.fromEntries(Object.entries(more).map(([k, v]) => [k, v.trim() || null])) }).eq('id', co.id);
      if (error) setMsg(error.message); else await done('Company details saved.');
    }}>
      <h2 className="font-bold">Company on challans and issue slips</h2>
      <input className={input} aria-label="Company name" placeholder="Company name" value={nm} onChange={(e) => setNm(e.target.value)} />
      <input className={input} aria-label="Company address" placeholder="Regd. office address" value={address} onChange={(e) => setAddress(e.target.value)} />
      <input className={input} aria-label="Company GSTIN" placeholder="GSTIN" value={gstin} onChange={(e) => setGstin(e.target.value)} />
      <div className="grid gap-2 sm:grid-cols-2">{([['email', 'E-mail'], ['phone', 'Contact number'], ['signatory', 'Who signs the challan'], ['signatory_title', 'Position (e.g. Proprietor)']] as const).map(([k, l]) => (
        <input key={k} className={input} aria-label={l} placeholder={l} value={more[k]} onChange={(e) => setMore((x) => ({ ...x, [k]: e.target.value }))} />))}</div>
      <button className={btn}>Save</button>
    </form>);
}

function MachineRow({ m, areas, done, setMsg }: { m: Machine; areas: Area[]; done: Done; setMsg: (m: string) => void }) {
  const nk = useNumKeys();
  const [kw, setKw] = useState(m.capacity_kw == null ? '' : String(m.capacity_kw)); const [area, setArea] = useState(m.area_id ?? '');
  const dirty = kw !== (m.capacity_kw == null ? '' : String(m.capacity_kw)) || area !== (m.area_id ?? '');
  return (
    <li className="flex items-center gap-2 p-2">
      <span className="w-14 font-semibold">{m.code}</span>
      <input className="h-11 w-20 rounded-lg border border-slate-300 px-2" {...nk} placeholder="kW" value={kw} onChange={(e) => setKw(e.target.value)} aria-label={`${m.code} kW`} />
      <select className="h-11 min-w-0 flex-1 rounded-lg border border-slate-300 px-2" value={area} onChange={(e) => setArea(e.target.value)} aria-label={`${m.code} area`}>
        <option value="">No area</option>{areas.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select>
      <button disabled={!dirty} className="h-11 rounded-lg btn-liquid px-3 text-sm font-semibold disabled:opacity-30" onClick={async () => {
        const { error } = await supabase().from('machines').update({ capacity_kw: kw === '' ? null : Number(kw), area_id: area || null }).eq('id', m.id);
        if (error) setMsg(error.message); else await done(`${m.code} saved.`);
      }}>Save</button>
    </li>);
}

// Devices for the pilot run (owner 09-12-2026): every device has an area; personal (one person) or shared (ticked roles only).
const AREAS: [Area_, string][] = [['lab', 'Lab'], ['laser', 'Laser'], ['polish', 'Polish'], ['admin', 'Admin (personal)'], ['owner', 'Owner (personal)']];
// owner 20-12-2026: a non-owner Admin may sign in on a shared Lab device (same account + PIN as his own phone); never the owner (0133)
const SHARED_ROLES: [string, string][] = [['admin', 'Admin'], ['supervisor', 'Shift Incharge'], ['operator', 'Lab operator'], ['laser', 'Laser'], ['polish', 'Polish'], ['viewer', 'Viewer']];
const sharedRoles = (area: Area_ | '') => SHARED_ROLES.filter(([k]) => k !== 'admin' || area === 'lab');
const AREA_ROLES: Record<string, string[]> = { lab: ['operator'], laser: ['laser'], polish: ['polish'] };
interface Setup { area: Area_ | ''; mode: 'personal' | 'shared'; person_id: string; roles: string[] }
const setupText = (d: Device, people: Person[]) => !d.area ? 'Not set up yet — set what it is for'
  : d.mode === 'personal' ? `${AREAS.find(([a]) => a === d.area)?.[1].replace(' (personal)', '')} · personal: ${people.find((p) => p.id === d.person_id)?.name ?? '—'}`
  : `${AREAS.find(([a]) => a === d.area)?.[1]} · shared: ${[...d.roles].sort((x, y) => SHARED_ROLES.findIndex(([k]) => k === x) - SHARED_ROLES.findIndex(([k]) => k === y))
      .map((x) => SHARED_ROLES.find(([k]) => k === x)?.[1] ?? x).join(', ')}`;

function DeviceSetupFields({ v, set, people }: { v: Setup; set: (s: Setup) => void; people: Person[] }) {
  const personalOk = people.filter((p) => p.active && (p.role === 'admin' || p.role === 'supervisor' || p.is_owner)
    && (v.area !== 'owner' || p.is_owner) && (v.area !== 'admin' || p.role === 'admin'));
  const pickArea = (a: Area_) => set(a === 'admin' || a === 'owner' ? { ...v, area: a, mode: 'personal', roles: [] } : { ...v, area: a, roles: v.mode === 'shared' ? AREA_ROLES[a] : [] });   // area change resets the ticks (drops Admin off a non-Lab device)
  return (
    <div className="space-y-2">
      <label className="block text-sm font-medium">Used for
        <select className={input} aria-label="Used for" value={v.area} onChange={(e) => pickArea(e.target.value as Area_)} required>
          <option value="">Choose…</option>{AREAS.map(([a, l]) => <option key={a} value={a}>{l}</option>)}</select></label>
      {(v.area === 'lab' || v.area === 'laser' || v.area === 'polish') && (
        <div className="flex gap-2" role="group" aria-label="Device kind">
          {(['shared', 'personal'] as const).map((m) => <button type="button" key={m} aria-pressed={v.mode === m}
            onClick={() => set({ ...v, mode: m, roles: m === 'shared' ? AREA_ROLES[v.area] ?? [] : [], person_id: m === 'shared' ? '' : v.person_id })}
            className={`h-11 flex-1 rounded-xl font-semibold ${v.mode === m ? 'ui-picked' : 'border border-slate-300 bg-white'}`}>{m === 'shared' ? 'Shared (floor)' : 'Personal mobile'}</button>)}
        </div>)}
      {v.area && v.mode === 'personal' && (
        <label className="block text-sm font-medium">Whose device
          <select className={input} aria-label="Whose device" value={v.person_id} onChange={(e) => set({ ...v, person_id: e.target.value })} required>
            <option value="">Choose the person…</option>{personalOk.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.is_owner ? 'owner' : p.role === 'supervisor' ? 'shift incharge' : p.role})</option>)}</select>
          <span className="block text-xs font-normal text-slate-500">Opens with this person already picked and asks only the PIN. Nobody else can sign in.</span></label>)}
      {v.area && v.mode === 'shared' && (
        <fieldset className="text-sm"><legend className="font-medium">Who can sign in</legend>
          <div className="mt-1 flex flex-wrap gap-2">{sharedRoles(v.area).map(([k, l]) => <label key={k} className="flex h-10 items-center gap-2 rounded-xl border border-slate-300 bg-white px-3">
            <input type="checkbox" checked={v.roles.includes(k)} onChange={(e) => set({ ...v, roles: e.target.checked ? [...v.roles, k] : v.roles.filter((x) => x !== k) })} />{l}</label>)}</div>
          <span className="block text-xs text-slate-500">Each person signs in with their own PIN. Admin only on a Lab device; the owner never signs in on a shared device.</span></fieldset>)}
    </div>);
}

// what each kind of device shows (owner 09-12-2026 "explain how different screen people appear")
const GUIDE: { k: string; title: string; who: string; opens: string; bar: string; tone: string }[] = [
  { k: 'lab-shared', title: 'Lab · shared floor phone / PC', tone: 'border-slate-900',
    who: 'The list of names shows only the ticked roles (usually lab operators and the plant head, and the admin if ticked). Each person taps their name and types their own PIN. The owner never appears here.',
    opens: 'Lab desk: machines to start or end, readings due, batches waiting in the lab.',
    bar: 'Today · Machines · Batches · Laser · Stock (a place shows only if that person has the right). The rest is under More.' },
  { k: 'laser-shared', title: 'Laser · shared phone / PC', tone: 'border-violet-400',
    who: 'Only people with the Laser role (or other ticked roles). Name + PIN.',
    opens: 'Laser desk: chocolates waiting for the laser, jobs at the laser, what to receive.',
    bar: 'Today · Laser (or Laser·Polish with the Laser | Polish switch, for someone who may do both) · Stock.' },
  { k: 'polish-shared', title: 'Polish · shared phone / PC', tone: 'border-violet-400',
    who: 'Only people with the Polish role (or other ticked roles). Name + PIN.',
    opens: 'Polish desk: pieces waiting for polish, jobs at polish, what to receive.',
    bar: 'Today · Polish · Stock.' },
  { k: 'personal', title: 'Personal mobile (lab, laser or polish)', tone: 'border-emerald-500',
    who: 'Opens with that one person already picked; it asks only their PIN. Nobody else can sign in on it.',
    opens: 'The same desk as its area (lab, laser or polish).',
    bar: 'Same as the shared device of that area, with that person’s rights.' },
  { k: 'admin', title: 'Admin · personal', tone: 'border-slate-900',
    who: 'Only the admin it belongs to; PIN only.',
    opens: 'Admin desk: everything waiting across the plant. Tabs on Today let the admin look at the Lab, Laser and Polish desks exactly as those people see them.',
    bar: 'Today · Machines · Batches · Laser·Polish · Stock. Admin (people, rights, devices) is under More.' },
  { k: 'owner', title: 'Owner · personal', tone: 'border-amber-500',
    who: 'Only the owner; PIN only.',
    opens: 'Owner desk: output, stock and insights in plain words, with a Dashboard. Tabs show every other desk.',
    bar: 'Today · Machines · Batches · Laser·Polish · Stock; Dashboard and reports under More.' },
];
function DeviceGuide() {
  return (
    <details className="mt-5 rounded-2xl bg-white p-4 shadow-sm" open>
      <summary className="cursor-pointer font-bold">How each device looks to people</summary>
      <p className="mt-1 text-sm text-slate-600">Each phone or PC signs in once with its user name (or mobile) and password. After that, every person uses their own 4-digit PIN. What a person sees depends on two things: the device (what it is used for) and the person’s rights.</p>
      <ul className="mt-3 space-y-3">{GUIDE.map((g) => (
        <li key={g.k} className={`border-l-4 pl-3 ${g.tone}`}>
          <b className="block">{g.title}</b>
          <dl className="mt-1 grid gap-y-1 text-sm sm:grid-cols-[7rem_1fr]">
            <dt className="font-semibold text-slate-500">Who signs in</dt><dd>{g.who}</dd>
            <dt className="font-semibold text-slate-500">Opens on</dt><dd>{g.opens}</dd>
            <dt className="font-semibold text-slate-500">Bottom bar</dt><dd>{g.bar}</dd>
          </dl></li>))}</ul>
      <p className="mt-3 text-sm text-slate-600"><b>Not set up yet:</b> the screen follows the person instead: laser people get the Laser desk, polish people the Polish desk, operators, plant head and viewers the Lab desk, the admin the Admin desk.</p>
      <p className="mt-1 text-sm text-slate-600"><b>Rights still apply everywhere:</b> a button or place someone has no right for is not shown, whatever the device.</p>
    </details>);
}

const configure = async (deviceId: string, v: Setup) => {
  const { error } = await supabase().rpc('device_configure', { p: { device_id: deviceId, area: v.area, mode: v.mode, person_id: v.person_id || null, roles: v.roles } });
  return error?.message ?? null;
};

function DeviceRow({ d, login, people, siteName, done, setMsg, act, mine, busy, err }: { d: Device; login: string | null | undefined; people: Person[]; siteName: (id: string | null) => string; done: Done; setMsg: (m: string) => void; act: (d: Device, a: 'off' | 'on' | 'remove') => Promise<void>;
  mine: boolean; busy: string | null; err: string | null }) {
  const [edit, setEdit] = useState(false); const [v, setV] = useState<Setup>({ area: d.area ?? '', mode: d.mode, person_id: d.person_id ?? '', roles: d.roles ?? [] });
  return (
    <li className="p-3">
      <div className="flex items-start justify-between gap-2">
        <div><div className="font-semibold">{d.label}{!d.active && <span className="ml-2 text-xs text-red-700">switched off</span>}
          {mine && <span className="ml-2 rounded-md bg-emerald-50 px-1.5 py-0.5 text-xs font-semibold text-emerald-800 ring-1 ring-inset ring-emerald-200">This device</span>}</div>
          {login !== undefined && <div className="mt-0.5 text-sm" aria-label={`Signs in with ${login ?? 'nothing'}`}><span className="text-slate-500">{login && isMobile(login) ? 'Mobile' : 'Signs in as'} </span>
            <span className="rounded-md bg-slate-100 px-1.5 py-0.5 font-mono text-[13px] font-semibold text-slate-800">{login ?? '—'}</span></div>}
          <div className={`text-sm ${d.area ? 'text-slate-700' : 'font-semibold text-amber-800'}`}>{setupText(d, people)}</div>
          <div className="text-xs text-slate-500">{d.kind} · {siteName(d.site_id)} · last seen {d.last_seen_at ? new Date(d.last_seen_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }) : 'never'}</div></div>
        {d.active && <button className="h-10 shrink-0 rounded-xl border border-slate-300 px-3 text-sm font-semibold" onClick={() => setEdit((x) => !x)} aria-expanded={edit}>{edit ? 'Close' : 'Set up'}</button>}
      </div>
      {/* switch off / on, remove (owner 10-12-2026): history stays; a removed device's user name is free again */}
      {/* owner 10-12-2026 "remove does not remove": the device you are using cannot be switched off or removed from itself,
          so those buttons are not offered there; any refusal is said right here under the buttons, in red */}
      {mine ? <p className="mt-2 text-xs text-slate-500">You are using this device now. To switch it off or remove it, do it from another phone or PC.</p>
        : <div className="mt-2 flex flex-wrap gap-2">
        {d.active
          ? <button disabled={!!busy} className="h-10 rounded-xl border border-red-200 px-3 text-sm font-semibold text-red-800 disabled:opacity-50" onClick={() => void act(d, 'off')}><Swap on={busy === 'off'} busy="Switching off…">Switch off</Swap></button>
          : <button disabled={!!busy} className="h-10 rounded-xl border border-slate-300 px-3 text-sm font-semibold text-slate-800 disabled:opacity-50" onClick={() => void act(d, 'on')}><Swap on={busy === 'on'} busy="Switching on…">Switch on</Swap></button>}
        <button disabled={!!busy} className="h-10 rounded-xl px-3 text-sm font-semibold text-red-700 underline disabled:opacity-50" onClick={() => void act(d, 'remove')}><Swap on={busy === 'remove'} busy="Removing…">Remove</Swap></button>
      </div>}
      {err && <p role="alert" className="mt-2 rounded-xl bg-red-50 p-2 text-sm font-semibold text-red-800">{err}</p>}
      {d.active && <DevicePassword d={d} />}
      {edit && <form className="mt-2 space-y-2" onSubmit={async (e) => { e.preventDefault(); const err = await configure(d.id, v); if (err) setMsg(err); else { setEdit(false); await done(`${d.label}: ${v.area} · ${v.mode}`); } }}>
        <DeviceSetupFields v={v} set={setV} people={people} /><button className={btn}>Save</button></form>}
    </li>);
}

// New password for a device (owner 14-12-2026, owner only). Old passwords cannot be shown (stored scrambled), so the owner
// sets a new one; it stays on screen until closed, to pass on. The phone already signed in stays signed in.
function DevicePassword({ d }: { d: Device }) {
  const { boot, person } = useSession();
  const owner = !!person && !!boot?.people.find((x) => x.id === person.personId)?.owner;
  const [open, setOpen] = useState(false); const [pw, setPw] = useState(''); const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null); const [saved, setSaved] = useState<string | null>(null);
  if (!owner) return null;
  const suggest = () => { const a = 'abcdefghjkmnpqrstuvwxyz'; let x = ''; for (let i = 0; i < 4; i++) x += a[Math.floor(Math.random() * a.length)]; return `${x}${Math.floor(1000 + Math.random() * 9000)}`; };
  const save = async () => {
    if (pw.length < 8) return setErr('The password needs at least 8 characters.');
    setBusy(true); setErr(null);
    try {
      const { data: { session } } = await supabase().auth.getSession();
      const ps = (await import('@/lib/db').then((m) => m.kvGet<{ id: string }>('person_session')))?.id ?? '';
      const r = await fetch('/api/admin/device-password', { method: 'POST', body: JSON.stringify({ device_id: d.id, password: pw }),
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token}`, 'x-person-session': ps } });
      const j = await r.json().catch(() => ({})) as { error?: string };
      if (!r.ok) return setErr(r.status === 403 ? 'Only the owner can do this. Sign in with the owner name and PIN.' : j.error || 'Could not change the password. Try again.');
      setSaved(pw); setPw(''); setOpen(false);
    } catch { setErr('No internet. Try again when online.'); } finally { setBusy(false); }
  };
  return (
    <div className="mt-2">
      {saved && <p role="status" className="mb-2 rounded-xl bg-emerald-50 p-2 text-sm text-emerald-900">New password for {d.label}:{' '}
        <span className="select-all rounded-md bg-white px-1.5 py-0.5 font-mono font-semibold">{saved}</span>{' '}
        <button className="ml-1 underline" onClick={() => setSaved(null)}>Close</button></p>}
      {!open ? <button className="h-10 rounded-xl border border-slate-300 px-3 text-sm font-semibold" onClick={() => { setOpen(true); setPw(suggest()); setErr(null); }}>New password</button>
        : <div className="flex flex-wrap items-center gap-2">
          <input className="h-10 w-44 rounded-xl border border-slate-300 px-3 font-mono" type="text" autoCapitalize="none" autoCorrect="off" spellCheck={false}
            aria-label={`New password for ${d.label}`} value={pw} onChange={(e) => setPw(e.target.value)} />
          <button disabled={busy} className="h-10 rounded-xl btn-liquid px-3 text-sm font-semibold disabled:opacity-50" onClick={() => void save()}><Swap on={busy} busy="Saving…">Save</Swap></button>
          <button className="h-10 px-2 text-sm underline" onClick={() => setOpen(false)}>Cancel</button></div>}
      {err && <p role="alert" className="mt-2 rounded-xl bg-red-50 p-2 text-sm font-semibold text-red-800">{err}</p>}
    </div>);
}

// server codes → plain words for the Add device form
function plainDeviceError(m: string) {
  const map: [RegExp, string][] = [
    [/Not signed in/i, 'Your PIN sign-in is not on the server yet. Make sure the internet is on, tap your name at the top, sign in again with your PIN, then try again.'],
    [/Admin only/i, 'Only an admin can add devices. Sign in with an admin PIN (online) and try again.'],
    [/SERVICE_ROLE_KEY/i, 'The server is missing its setup key, so devices cannot be added. Tell the developer.'],
    [/PICK_THE_PERSON/, 'Choose whose device it is.'], [/TICK_WHO_CAN_SIGN_IN/, 'Tick who can sign in on it.'],
    [/AREA_REQUIRED/, 'Choose what the device is used for.'],
    [/PERSONAL_DEVICE_IS_FOR/, 'A personal device is only for the owner, an admin or the plant head.'],
    [/OWNER_DEVICE_NEEDS_THE_OWNER/, 'An Owner device must belong to the owner.'], [/ADMIN_DEVICE_NEEDS_AN_ADMIN/, 'An Admin device must belong to an admin.'],
    [/ADMIN_NEVER_ON_SHARED_DEVICE|SHARED_DEVICE_IS_FOR/, 'A shared device is only for Lab, Laser or Polish people (Admin only on a Lab device).'],
    [/password/i, 'The password is not accepted. Use at least 8 characters.'],
  ];
  return map.find(([r]) => r.test(m))?.[1] ?? m;
}

function Devices({ sites, devices, people, siteName, done, setMsg }: { sites: Site[]; devices: Device[]; people: Person[]; siteName: (id: string | null) => string; done: Done; setMsg: (m: string) => void }) {
  const [setup, setSetup] = useState<Setup>({ area: '', mode: 'shared', person_id: '', roles: [] });
  const [label, setLabel] = useState(''); const [site, setSite] = useState(''); const [kind, setKind] = useState('phone');
  const [email, setEmail] = useState(''); const [password, setPassword] = useState(''); const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null); const errRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => { if (!site && sites[0]) setSite(sites[0].id); }, [sites, site]);
  // each device's sign-in id (user name / mobile), read on the server
  const [logins, setLogins] = useState<Record<string, string | null> | null>(null);
  const headers = async () => {
    const { data: { session } } = await supabase().auth.getSession();
    const ps = (await import('@/lib/db').then((m) => m.kvGet<{ id: string }>('person_session')))?.id ?? '';
    return { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token}`, 'x-person-session': ps };
  };
  useEffect(() => { void (async () => { try { const r = await fetch('/api/admin/device-logins', { headers: await headers() }); if (r.ok) setLogins((await r.json()).logins); } catch { /* offline */ } })(); }, [devices]);
  const { boot } = useSession(); const mine = boot?.device.id ?? null;
  const [actBusy, setActBusy] = useState<{ id: string; a: string } | null>(null); const [rowErr, setRowErr] = useState<Record<string, string>>({});
  const plainActError = (status: number, e?: string) => status === 401 || /not signed in/i.test(e ?? '')
    ? 'Your sign-in on this screen has ended. Tap your name at the top, enter your PIN (with internet on), then try again.'
    : status === 403 ? 'Only an admin can do this. Sign in with an admin name and PIN (with internet on), then try again.'
    : e || 'Could not change the device. Try again.';
  const act = async (d: Device, a: 'off' | 'on' | 'remove') => {
    const ask = a === 'off' ? `Switch off "${d.label}"? It is signed out and nobody can use it until you switch it on again. Its history stays.`
      : a === 'remove' ? `Remove "${d.label}" for good? It is signed out and leaves this list. Its history stays, and its user name can be used for a new device. This cannot be undone.` : null;
    if (ask && !window.confirm(ask)) return;
    setActBusy({ id: d.id, a }); setRowErr((x) => { const n = { ...x }; delete n[d.id]; return n; });
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 30000);
    try {
      const r = await fetch('/api/admin/devices', { method: 'PATCH', headers: await headers(), body: JSON.stringify({ device_id: d.id, action: a }), signal: ctl.signal });
      const j = await r.json().catch(() => ({})) as { error?: string };
      if (!r.ok) { setRowErr((x) => ({ ...x, [d.id]: plainActError(r.status, j.error) })); return; }
      await done(a === 'off' ? `${d.label} is switched off.` : a === 'on' ? `${d.label} is switched on again.` : `${d.label} is removed.`);
    } catch (e) {
      setRowErr((x) => ({ ...x, [d.id]: (e as Error).name === 'AbortError' ? 'The server did not answer in 30 seconds. Check the internet and try again.' : 'No internet. Try again when online.' }));
    } finally { clearTimeout(t); setActBusy(null); }
  };
  return (
    <>
      {/* owner 10-12-2026 "Create device not working": every problem is said right under the button, in plain words,
          and the button never stays stuck on "Creating…" (no internet, slow or failed server reply) */}
      <form noValidate className="mb-5 space-y-2 rounded-2xl bg-white p-4 shadow-sm" onSubmit={async (e) => {
        e.preventDefault(); setErr(null);
        const fail = (m: string) => { setErr(m); requestAnimationFrame(() => errRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' })); };
        if (!label.trim()) return fail('Type a label for the device, e.g. "Lab phone 1".');
        if (!site) return fail('Choose the site.');
        if (!setup.area) return fail('Choose what the device is used for.');
        if (setup.mode === 'personal' && !setup.person_id) return fail('Choose whose device it is.');
        if (setup.mode === 'shared' && !setup.roles.length) return fail('Tick who can sign in on it.');
        if (!email.trim()) return fail('Type a user name or mobile number for the device.');
        const bad = loginProblem(email); if (bad) return fail(bad);
        if (password.length < 8) return fail('The password needs at least 8 characters.');
        if (!navigator.onLine) return fail('No internet. Connect and try again.');
        setBusy(true);
        try {
          const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 30_000);
          const r = await fetch('/api/admin/devices', { method: 'POST', headers: await headers(), signal: ctl.signal,
            body: JSON.stringify({ label: label.trim(), site_id: site, kind, login: email, password, setup }) }).finally(() => clearTimeout(t));
          const j = await r.json().catch(() => ({ error: `The server did not answer properly (${r.status}). Try again.` }));
          if (!r.ok) return fail(plainDeviceError(j.error ?? `Could not create the device (${r.status}).`));
          setLabel(''); setEmail(''); setPassword(''); setSetup({ area: '', mode: 'shared', person_id: '', roles: [] });
          await done(`Device "${j.device.label}" created. On that phone open the app and sign in with ${email.trim()} and the password.`);
        } catch (x) {
          fail((x as Error)?.name === 'AbortError' ? 'The server took too long. Check the internet and try again.' : 'Could not reach the server. Check the internet and try again.');
        } finally { setBusy(false); }
      }}>
        <h2 className="font-bold">Add device (phone / PC)</h2>
        <input className={input} placeholder='Label, e.g. "Masma floor phone 1"' required value={label} onChange={(e) => setLabel(e.target.value)} />
        <div className="grid grid-cols-2 gap-2">
          <select className={input} value={site} onChange={(e) => setSite(e.target.value)}>{sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
          <select className={input} value={kind} onChange={(e) => setKind(e.target.value)}><option value="phone">Phone</option><option value="tablet">Tablet</option><option value="office_pc">Office PC</option></select>
        </div>
        <DeviceSetupFields v={setup} set={setSetup} people={people} />
        <label className="block text-sm font-medium">Sign-in: user name or mobile number
          <input className={input} type="text" aria-label="Device user name or mobile" autoCapitalize="none" autoCorrect="off" spellCheck={false}
            placeholder="e.g. laser-phone-1 or 98250 12345" required value={email} onChange={(e) => setEmail(e.target.value)} />
          <span className="block text-xs font-normal text-slate-500">No email needed. Typed once on that phone with the password; after that each person uses their PIN.</span></label>
        <input className={input} type="password" placeholder="Password (8+ characters)" required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} />
        <button disabled={busy} className={btn}><Swap on={busy} busy="Creating…">Create device</Swap></button>
        {err && <p ref={errRef} role="alert" className="rounded-xl bg-red-50 p-3 text-sm font-medium text-red-800">{err}</p>}
      </form>
      <ul className="divide-y divide-slate-100 rounded-2xl bg-white shadow-sm">
        {devices.filter((d) => d.active).map((d) => <DeviceRow key={d.id} d={d} login={logins ? logins[d.id] ?? null : undefined} people={people} siteName={siteName} done={done} setMsg={setMsg} act={act} mine={d.id === mine} busy={actBusy?.id === d.id ? actBusy.a : null} err={rowErr[d.id] ?? null} />)}
      </ul>
      {devices.some((d) => !d.active) && (
        <details className="mt-4 rounded-2xl bg-white shadow-sm">
          <summary className="min-h-12 cursor-pointer p-3 font-semibold text-slate-600">Switched off ({devices.filter((d) => !d.active).length}) · cannot sign in, history kept</summary>
          <ul className="divide-y divide-slate-100 border-t border-slate-100 text-slate-500" aria-label="Switched off devices">
            {devices.filter((d) => !d.active).map((d) => <DeviceRow key={d.id} d={d} login={logins ? logins[d.id] ?? null : undefined} people={people} siteName={siteName} done={done} setMsg={setMsg} act={act} mine={d.id === mine} busy={actBusy?.id === d.id ? actBusy.a : null} err={rowErr[d.id] ?? null} />)}
          </ul>
        </details>)}
      <DeviceGuide />
    </>
  );
}
