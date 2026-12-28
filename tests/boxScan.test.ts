import { describe, expect, it } from 'vitest';
import { filterText, isLabelPayload, searchCode } from '../src/lib/boxScan';

describe('a label scanned into a box search (28-12-2026)', () => {
  const byId = (id: string) => (id === '11111111-1111-1111-1111-111111111111' ? 'PKT-21' : null);
  it('links and routes become the code they name', () => {
    expect(searchCode('https://pearllgd.com/scan?c=CH_1113', byId)).toBe('CH_1113');
    expect(searchCode('/boxes?no=BOX-3', byId)).toBe('BOX-3');
    expect(searchCode('https://app.pearllgd.com/packet?id=11111111-1111-1111-1111-111111111111', byId)).toBe('PKT-21');
  });
  it('label texts become the number; typed text is left alone', () => {
    expect(searchCode('PEARL|3000022408|B22408|1.25ct')).toBe('3000022408');
    expect(searchCode('PKT-21')).toBe('PKT-21');
    expect(searchCode('CH PE25-OCT01-26 C5 CH-1111')).toBe('CH_1111');
    expect(searchCode('PE04 MAY01')).toBe('PE04 MAY01');
    expect(searchCode('4.6 mm')).toBe('4.6 mm');
  });
  it('short codes and barcodes filter by the lot’s own number', () => {
    expect(filterText('C1004')).toBe('CH_1004'); expect(filterText('ch-1004')).toBe('CH_1004');
    expect(filterText('3000022408')).toBe('B22408'); expect(filterText('1000000217')).toBe('S217');
    expect(filterText('PE04 MAY01')).toBe('PE04 MAY01');
  });
  it('only a link or label text is cleaned by itself', () => {
    expect(isLabelPayload('https://pearllgd.com/scan?c=CH_1')).toBe(true); expect(isLabelPayload('PEARL|1|2')).toBe(true);
    expect(isLabelPayload('CH_1113')).toBe(false); expect(isLabelPayload('pearl')).toBe(false);
  });
});
