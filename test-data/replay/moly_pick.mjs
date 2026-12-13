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
const bottom = page.getByRole('group', { name: 'Bottom moly' });
const opts = async (slot, step) => (await slot.getByRole('group', { name: step }).getByRole('button').allInnerTexts()).map((x) => x.replace(/\s+/g, ' ').trim());
// top: flat only; diameter (80 is the only flat size here, so it is taken by itself) → thickness → number
const th = await opts(top, 'Thickness');
E.check('MOLY', 'top: flat, one diameter taken by itself, then thickness', th.length === 2 && th[0].startsWith('4 mm') && th[1].startsWith('5 mm') && (await top.getByRole('list', { name: 'Chosen so far' }).innerText()).includes('80 mm'), th.join(' | '));
await top.getByRole('group', { name: 'Thickness' }).getByRole('button', { name: /^4 mm/ }).click();
const nums = await opts(top, 'Number');
E.check('MOLY', 'then the free numbers of 80 × 4', nums.join(',') === '#1,#2', nums.join(','));
await top.getByRole('button', { name: 'Flat 80 × 4 · #2' }).click();
// bottom: diameter → (groove taken by itself at 64) → thickness → groove / ring → number
const d = await opts(bottom, 'Diameter');
E.check('MOLY', 'bottom opens next and asks the diameter, biggest first', d.length >= 2 && d[0].startsWith('80 mm') && d.some((x) => x.startsWith('64 mm')), d.join(' | '));
await bottom.getByRole('group', { name: 'Diameter' }).getByRole('button', { name: /^64 mm/ }).click();
const x = await opts(bottom, 'Groove / ring');
E.check('MOLY', 'groove at 64 × 4 taken by itself; G45 / ring 9.5 / G50 told apart', x.some((v) => v.startsWith('G45 ')) && x.some((v) => /ring 9\.5/.test(v)) && x.some((v) => v.startsWith('G50')), x.join(' | '));
await bottom.getByRole('group', { name: 'Groove / ring' }).getByRole('button', { name: /^G45 \d/ }).click();
await bottom.getByRole('button', { name: /Groove 64 × 4 · G45 · #3/ }).click();
const stack = await page.getByRole('textbox', { name: /^Moly stacking/ }).inputValue();
E.check('MOLY', 'stacking text top first, as on paper', stack === '80*4(F) & 64*4*0.5(G45)', stack);
E.check('MOLY', 'readable names with the Kodllin code under', (await top.innerText()).includes('Flat 80 × 4 · #2') && (await top.innerText()).includes('F/80/4/F/0/0002'));
await page.locator('section').filter({ has: top }).screenshot({ path: 'screenshots/MOLY_section.png' });
E.check('MOLY', 'no warning when right way round', !(await page.getByRole('button', { name: 'Swap top and bottom' }).isVisible().catch(() => false)));
// a step can be chosen again from the path
await bottom.getByRole('button', { name: 'Change' }).click(); await bottom.getByRole('group', { name: 'Diameter' }).getByRole('button', { name: /^64 mm/ }).click();
await page.locator('section').filter({ has: top }).screenshot({ path: 'screenshots/MOLY_steps.png' });
await bottom.getByRole('button', { name: 'Diameter 64 mm, change' }).click();
E.check('MOLY', 'tapping a chosen step goes back to it', await bottom.getByRole('group', { name: 'Diameter' }).isVisible().catch(() => false));
await bottom.getByRole('button', { name: 'Close' }).click();
// wrong way round → hint + swap
await top.getByRole('button', { name: 'Change' }).click(); await top.getByRole('searchbox').fill('G50'); await top.getByRole('button', { name: /Groove 64 × 4 · G50 · #5/ }).click();
await bottom.getByRole('button', { name: /Change|Choose/ }).click(); await bottom.getByRole('searchbox').fill('F/80/5'); await bottom.getByRole('button', { name: /Flat 80 × 5 · #1/ }).click();
const swap = page.getByRole('button', { name: 'Swap top and bottom' });
E.check('MOLY', 'groove on top + flat below → hint with Swap', await swap.isVisible().catch(() => false));
await swap.click();
E.check('MOLY', 'Swap puts the flat on top', (await top.innerText()).includes('Flat 80 × 5') && !(await swap.isVisible().catch(() => false)));
await P.browser.close(); process.exit(0);
