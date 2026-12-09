// Moly slots in Make a batch (owner 09-12-2026): top = flat, bigger; bottom = smaller, usually groove; readable numbers; paper stacking text.
import * as E from './engine.mjs';
import { execFileSync } from 'node:child_process';
const q = (sql) => execFileSync('psql', ['postgresql://postgres:postgres@127.0.0.1:54322/postgres', '-qAt', '-c', sql], { encoding: 'utf8' }).trim();
// local test molies shaped like the real ones (only if missing)
q(`do $$ declare s uuid := (select id from sites order by created_at limit 1); r record; t uuid; begin
  for r in select * from (values ('Flat',80.0,4.0,0.0,'no','F/80/4/F/0/0001'),('Flat',80.0,4.0,0.0,'no','F/80/4/F/0/0002'),('Flat',80.0,5.0,0.0,'no','F/80/5/F/0/0001'),
      ('Groove',64.0,4.0,0.0,'0.5(G45)','G/64/4/G/0.5(G45)/0003'),('Groove',64.0,4.0,9.5,'0.5(G45)','G/64/4/9.5/0.5(G45)/0003'),('Groove',64.0,4.0,0.0,'0.5(G50)','G/64/4/G/0.5(G50)/0005')) v(k,d,th,rw,bt,no) loop
    select id into t from moly_types where kind = r.k and diameter = r.d and thickness = r.th and coalesce(button_details,'') = r.bt and coalesce(ring_width,0) = r.rw limit 1;
    if t is null then insert into moly_types(kind, diameter, thickness, ring_width, button_details, code) values (r.k, r.d, r.th, r.rw, r.bt, 'TEST/' || r.no) returning id into t; end if;
    insert into molies(moly_no, moly_type_id, site_id) values (r.no, t, s) on conflict (moly_no) do nothing;
  end loop; end $$;`);
const P = await E.floorPhone('molypick', new Date()); const { page } = P;
await E.as(P, 'Jaivik'); await E.onlineSession(P, 'Jaivik');
await page.evaluate(() => localStorage.removeItem('pearl-last-molies'));
await E.go(P, '/batches?make=1');
const top = page.getByRole('group', { name: 'Top moly' }); await top.waitFor({ timeout: 20000 });
// top opens first, on Flat, biggest first
const sizes = await top.getByRole('group', { name: 'Size' }).getByRole('button').allInnerTexts();
E.check('MOLY', 'top moly lists flat sizes, biggest first', sizes.length >= 2 && /^80 × 4/.test(sizes[0]) && sizes.every((s) => !/G4|G5/.test(s)), sizes.join(' | '));
await top.getByRole('button', { name: /^80 × 4/ }).click();
const nums = await top.getByRole('group', { name: 'Number' }).getByRole('button').allInnerTexts();
E.check('MOLY', 'then the free numbers of that size', nums.join(',').includes('#1') && nums.join(',').includes('#2'), nums.join(','));
await top.getByRole('button', { name: 'Flat 80 × 4 · #2' }).click();
const bottom = page.getByRole('group', { name: 'Bottom moly' });
const bsizes = await bottom.getByRole('group', { name: 'Size' }).getByRole('button').allInnerTexts();
E.check('MOLY', 'bottom opens next, on groove sizes (G45 / ring 9.5 told apart)', bsizes.some((s) => s.startsWith('64 × 4 · G45 ·') || s.startsWith('64 × 4 · G45')) && bsizes.some((s) => /ring 9\.5/.test(s)) && bsizes.every((s) => !/^80 × [45]\b(?! ·)/.test(s)), bsizes.join(' | '));
await bottom.getByRole('searchbox').fill('G45'); await bottom.getByRole('button', { name: /Groove 64 × 4 · G45 · #3/ }).first().click();
const stack = await page.getByRole('textbox', { name: /^Moly stacking/ }).inputValue();
E.check('MOLY', 'stacking text top first, as on paper', stack === '80*4(F) & 64*4*0.5(G45)', stack);
E.check('MOLY', 'readable names with the Kodllin code under', (await top.innerText()).includes('Flat 80 × 4 · #2') && (await top.innerText()).includes('F/80/4/F/0/0002'), (await top.innerText()).replace(/\n/g, ' | '));
await page.getByRole('group', { name: 'Top moly' }).screenshot({ path: 'screenshots/MOLY_top.png' });
await page.locator('section').filter({ has: page.getByRole('group', { name: 'Top moly' }) }).screenshot({ path: 'screenshots/MOLY_section.png' });
// wrong way round → hint + swap
await page.getByRole('button', { name: 'Swap top and bottom' }).waitFor({ timeout: 1000 }).then(() => E.check('MOLY', 'no warning when right way round', false), () => E.check('MOLY', 'no warning when right way round', true));
await top.getByRole('button', { name: 'Remove top moly' }).click(); await bottom.getByRole('button', { name: 'Remove bottom moly' }).click();
await top.getByRole('button', { name: 'Choose' }).click(); await top.getByRole('button', { name: 'Groove', exact: true }).click(); await top.getByRole('button', { name: /^64 × 4 · G50/ }).click(); await top.getByRole('button', { name: /#5/ }).click();
await bottom.getByRole('button', { name: /Choose|Close/ }).first().click().catch(() => {});
if (!(await bottom.getByRole('group', { name: 'Type' }).isVisible().catch(() => false))) await bottom.getByRole('button', { name: 'Choose' }).click();
await bottom.getByRole('button', { name: 'Flat', exact: true }).click(); await bottom.getByRole('button', { name: /^80 × 5/ }).click(); await bottom.getByRole('button', { name: /#1/ }).click();
const swap = page.getByRole('button', { name: 'Swap top and bottom' });
E.check('MOLY', 'groove on top + flat below → hint with Swap', await swap.isVisible().catch(() => false));
await page.locator('section').filter({ has: page.getByRole('group', { name: 'Top moly' }) }).screenshot({ path: 'screenshots/MOLY_warn.png' });
await swap.click();
E.check('MOLY', 'Swap puts the flat on top', (await top.innerText()).includes('Flat 80 × 5') && !(await swap.isVisible().catch(() => false)));
await P.browser.close(); process.exit(0);
