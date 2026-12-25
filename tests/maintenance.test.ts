import { describe, expect, it } from 'vitest';
import { addressUnder, challanName, type DayReport, downFor, fromIstInput, goodsLine, isBack, istInput, lineFromPart, machineTag, outFor, partChoices, partGap, partLine, type PartLog, readyChoices, readyText, type RegPart, reportText, type RLine } from '@/lib/maintenance';

const now = +new Date('2026-12-24T10:00:00Z');   // 15:30 factory time
const reg = (id: string, slot: string, status: RegPart['status'], machine_id: string | null, repaired = false): RegPart => ({ id, slot, status, machine_id, machine: machine_id, category: null, description: null, manufacturer: null, model: null, serial: id,
  made: null, calibrated_by: null, medium: null, rating: null, interface: null, since: '', note: null, repaired });
const log = (o: Partial<PartLog>): PartLog => ({ id: 'x', machine_id: 'a', machine: 'PE08', maintenance_id: null, kind: 'replaced', part_name: 'Turbo pump', old_serial: 'A1', new_serial: 'B2', note: null, at: '2026-12-24T05:00:00Z', by: 'Ravi', ...o });

describe('maintenance workbench (0168)', () => {
  it('says how long a machine is down', () => {
    expect(downFor('2026-12-24T09:15:00Z', now)).toBe('45 min');
    expect(downFor('2026-12-24T02:40:00Z', now)).toBe('7:20 h');
    expect(downFor('2026-12-22T05:00:00Z', now)).toBe('2 d 5 h');
  });
  it('ready time counts down, then says late', () => {
    expect(readyText('2026-12-25T00:00:00Z', now)).toMatchObject({ late: false, t: expect.stringContaining('in 14 h') });
    expect(readyText('2026-12-24T07:00:00Z', now)).toMatchObject({ late: true, t: expect.stringContaining('3 h late') });
    expect(readyText(null, now)).toBeNull();
  });
  it('ready choices are factory time and never in the past', () => {
    const c = readyChoices(now); expect(c[0]).toEqual(['Today 20:00', '2026-12-24T14:30:00.000Z']); expect(c[1]).toEqual(['Tomorrow 08:00', '2026-12-25T02:30:00.000Z']);
    expect(readyChoices(+new Date('2026-12-24T16:00:00Z'))[0][0]).toBe('Tomorrow 08:00');
    expect(fromIstInput(istInput('2026-12-25T02:30:00.000Z'))).toBe('2026-12-25T02:30:00.000Z'); expect(fromIstInput('')).toBeNull();
  });
  it('a part line tells where it came from and where the old one went', () => {
    expect(partLine(log({ source: 'machine', other_machine: 'PE14', old_to: 'spare' }))).toEqual({ title: 'Turbo pump replaced', sub: 'taken from PE14 · serial A1 → B2 · old one to spare stock' });
    expect(partLine(log({ source: 'new', data: { supplier: 'Shop', cost: 1200 } })).sub).toBe('new purchase from Shop · serial A1 → B2 · ₹1200');
    expect(partLine(log({ kind: 'taken', other_machine: 'PE08', old_serial: 'B2', new_serial: null }))).toEqual({ title: 'Turbo pump given to PE08', sub: 'Serial B2' });
    expect(partLine(log({ kind: 'taken', other_machine: 'PE08', old_serial: 'B2', new_serial: 'A1' })).title).toBe('Turbo pump swapped with PE08');
    expect(partLine(log({}))).toEqual({ title: 'Turbo pump replaced', sub: 'serial A1 → B2' });   // an entry from an older phone
  });
  it('offers the right parts per source, the same kind first', () => {
    const all = [reg('s1', 'Pyrometer', 'spare', null), reg('s2', 'H2 MFC', 'spare', null), reg('r1', 'H2 MFC', 'spare', null, true), reg('d1', 'Pyrometer', 'fitted', 'PE14'), reg('d2', 'CH4 MFC', 'fitted', 'PE14'), reg('d3', 'H2 MFC', 'fitted', 'PE14'), reg('me', 'H2 MFC', 'fitted', 'PE08'), reg('x', 'H2 MFC', 'at_repair', null)];
    expect(partChoices(all, 'spare', 'H2 MFC', 'PE08').map((p) => p.id)).toEqual(['s2', 's1']);
    expect(partChoices(all, 'repair', 'H2 MFC', 'PE08').map((p) => p.id)).toEqual(['r1']);
    expect(partChoices(all, 'machine', 'H2 MFC', 'PE08', 'PE14').map((p) => p.id)).toEqual(['d3', 'd2', 'd1']);
    expect(partChoices(all, 'new', 'H2 MFC', 'PE08')).toEqual([]);
  });
  it('a swap cannot be saved without its source', () => {
    const f = { machine: 'a', name: 'Pump', kind: 'replaced' as const, source: '' as const, donor: '', partId: '', serial: '', oldPartId: '', oldTo: 'removed' };
    expect(partGap(f)).toMatch(/come from/); expect(partGap({ ...f, source: 'machine' })).toMatch(/Which machine/); expect(partGap({ ...f, source: 'machine', donor: 'b' })).toMatch(/serial/);
    expect(partGap({ ...f, source: 'new' })).toMatch(/serial/); expect(partGap({ ...f, source: 'spare', partId: 'p' })).toBeNull(); expect(partGap({ ...f, kind: 'change' })).toBeNull();
  });
  it('the day as text', () => {
    const r: DayReport = { day: '2026-12-24', site: { name: 'Masma', company: 'Pearl Exim' }, out: 1, repairs: [], parts: [log({ source: 'machine', other_machine: 'PE14' }), log({ id: 'y', machine: 'PE14', kind: 'taken', other_machine: 'PE08', old_serial: 'B2', new_serial: null })],
      machines: [{ code: 'PE08', mt_no: 'MT/0001', reason: 'Vacuum issue / leak', note: null, started_at: '2026-12-24T03:00:00Z', started_by: 'Ravi', ended_at: null, ended_by: null, end_note: null, hours_day: 7, hours_all: 7, blocker: 'Waiting for a part', expected_at: null,
        logs: [{ id: 'l', machine_id: 'a', maintenance_id: 'm', at: '2026-12-24T04:00:00Z', by: 'Ravi', work: 'Pump opened', blocker: null, expected_at: null, photos: [] }] }] };
    const t = reportText(r);
    expect(t).toContain('1 down · 0 back in work · 1 parts changed · 1 challan out'); expect(t).toContain('- 09:30 Pump opened (Ravi)'); expect(t).toContain('Turbo pump replaced: taken from PE14'); expect(t).toContain('Ready: no time yet'); expect(t).toContain('- PE14: Turbo pump given to PE08');
  });
});

describe('repair challans (0169)', () => {
  it('does not print the city twice under the party', () => {
    expect(addressUnder('Alicat Service Surat', 'Surat')).toBeNull(); expect(addressUnder('Alicat Service, SURAT', ' surat. \n')).toBeNull(); expect(addressUnder('Alicat', null)).toBeNull(); expect(addressUnder(null, 'Surat')).toBe('Surat');
    expect(addressUnder('Alicat Service Surat', '12 Ring Road, Surat')).toBe('12 Ring Road, Surat'); expect(addressUnder('Alicat Service Surat', '12 Ring Road\nSurat')).toBe('12 Ring Road'); expect(addressUnder('Suratwala Pumps', 'Surat')).toBe('Surat');
  });
  it('a line on paper: part, machine tag, make, model, serial, range', () => {
    expect(machineTag('PE08')).toBe('[PE-08]'); expect(machineTag(null)).toBe('');
    expect(goodsLine({ part_name: 'CH4 MFC', machine: 'PE08', make: 'Alicat', model: 'MC-100', serial: '123', rating: 'Range: 100 SCCM' })).toEqual({ head: 'CH4 MFC [PE-08]', sub: 'Alicat MC-100 · S/N 123 · Range 100 SCCM' });
    expect(goodsLine({ part_name: 'Cable', machine: null, make: null, model: null, serial: null, rating: null })).toEqual({ head: 'Cable', sub: '' });
  });
  it('the paper number names the challan, the RP number only before it had one', () => {
    expect(challanName({ challan_no: 147, repair_no: 'RP/0004' })).toBe('Challan 147'); expect(challanName({ challan_no: null, repair_no: 'RP/0001' })).toBe('RP/0001');
  });
  it('days out and overdue count factory days', () => {
    expect(outFor({ sent_at: '2026-12-24T01:00:00Z', expected_back: null }, now)).toEqual({ days: 0, late: 0, text: 'Sent today' });
    expect(outFor({ sent_at: '2026-12-13T19:00:00Z', expected_back: '2026-12-22' }, now)).toEqual({ days: 10, late: 2, text: '10 days out · 2 days overdue' });   // 19:00 UTC is already the 14th here
    expect(outFor({ sent_at: '2026-12-23T05:00:00Z', expected_back: '2026-12-24' }, now)).toMatchObject({ days: 1, late: 0 });
  });
  it('a part added from the register brings its machine, serial, model and range', () => {
    expect(lineFromPart({ ...reg('S9', 'H2 MFC', 'fitted', 'PE14'), model: 'M100', rating: '500 SCCM' }, 'k')).toMatchObject({ part_id: 'S9', machine: 'PE14', part_name: 'H2 MFC', serial: 'S9', model: 'M100', rating: '500 SCCM', qty: '1' });
  });
  it('knows which lines are back, also from a server without the new fields', () => {
    const l = (o: Partial<RLine>) => ({ id: 'l', part_name: 'x', serial: null, qty: 1, problem: null, back_serial: null, back_ok: null, ...o });
    expect(isBack(l({ returned_at: '2026-12-24T00:00:00Z' }))).toBe(true); expect(isBack(l({ returned_at: null, back_ok: null }))).toBe(false); expect(isBack(l({ back_ok: true }))).toBe(true);
  });
});
