import { describe, expect, it } from 'vitest';
import { avgOf, factsText, sumOf } from '../src/lib/facts';
import type { Handover } from '../src/lib/handover';
import { issueLabels, type PBox } from '../src/lib/packets';
import { boxPlace, boxPlaces, eventRoute, handRoute, place, routeText } from '../src/lib/route';
import { rememberBoxes } from '../src/lib/boxRole';
import { readScan } from '../src/lib/scanResolve';

const h = (o: Partial<Handover>) => ({ kind: 'laser', from: 'Deenanath', to: 'Jayesh', what: null, ...o }) as Handover;
describe('From → To · For', () => {
  it('live at Issue it names the real box', () => {
    expect(boxPlace('BOX-1')).toBe('BOX-1'); rememberBoxes([{ box_no: 'BOX-1', name: null, role: 'hold_laser' }]);
    expect(routeText({ from: boxPlace('BOX-1'), to: place('Laser', 'Jayesh'), purpose: 'Separate + Same Ht Facing' })).toBe('From: Hold for Laser → To: Laser (Jayesh) · For: Separate + Same Ht Facing');
    expect(boxPlaces(['BOX-1', null, 'BOX-1'])).toBe('Hold for Laser + Lab Office'); expect(boxPlaces([])).toBe('Lab Office');
  });
  it('each kind of hand-over', () => {
    expect(routeText(handRoute(h({ what: 'Separate, Same Ht Facing' })))).toBe('From: Lab Office (Deenanath) → To: Laser (Jayesh) · For: Separate + Same Ht Facing');
    expect(routeText(handRoute(h({ kind: 'polish', what: 'Both sides' })))).toBe('From: Lab Office (Deenanath) → To: Polish (Jayesh) · For: Polish, both sides');
    expect(handRoute(h({ kind: 'polish', send: { processes: ['Separate'] } as Handover['send'] })).from).toBe('Laser (Deenanath)');
    expect(handRoute(h({ kind: 'polish_return' }))).toMatchObject({ from: 'Polish (Deenanath)', to: 'Lab Office Vault (Jayesh)' });
    expect(handRoute(h({ kind: 'transfer', what: 'To Growth' })).to).toBe('Growth (Jayesh)');
  });
  it('history lines say it only when the piece moved', () => {
    expect(eventRoute({ event_type: 'issued', ref_table: 'laser_jobs' })).toMatchObject({ from: 'Lab Office', to: 'Laser' }); expect(eventRoute({ event_type: 'sent_to_polish' })).toMatchObject({ to: 'Polish' });
    expect(eventRoute({ event_type: 'polished' })).toMatchObject({ from: 'Polish', to: 'Lab Office' }); expect(eventRoute({ event_type: 'measured' })).toBeNull(); expect(eventRoute({ event_type: 'loaded' })).toBeNull();
  });
});
describe('facts line', () => {
  it('one order, "—" when not known', () => {
    expect(factsText({ pcs: 32, h: 4.5, ct: 131.1, where: 'BOX-1' })).toBe('32 pcs · avg H 4.50 mm · 131.10 ct · BOX-1'); expect(factsText({})).toBe('— pcs · avg H — mm · — ct'); expect(factsText({ one: true, h: '4', ct: null })).toBe('H 4.00 mm · — ct');
    expect(avgOf([2, null, 4])).toBe(3); expect(sumOf([2, null])).toBeNull();   // a total with a weight missing would be wrong
  });
});
it('the printed label of an issued half names the job that left, the other one the packet that stayed', () => {
  const id = '00000051-0000-4000-8000-000000000000', job = '00000009-0000-4000-8000-000000000000'; const items = [1, 2, 3].map((n) => ({ id: `i${n}`, no: `B${n}`, type: 'block', weight: 1, height: 1 }));
  const { labels: l } = issueLabels({ [id]: { box: { id, box_no: 'PKT-12', items } as unknown as PBox, ids: ['i1'] } }, { [id]: { machine: 'PE04', run: 'DEC01-26', cycle: 5, split_seq: 0 } as never }, { kind: 'laser', id: job });
  const [out, stay] = l.map((x) => readScan(x.qr!)); expect(out.job).toMatchObject({ kind: 'laser', id: job }); expect(out.oldHalf).toBe(false); expect(out.job?.no).toBe('PKT-12-A'); expect(stay.box?.no).toBe('PKT-12');
});
