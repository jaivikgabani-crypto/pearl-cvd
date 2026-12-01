// Run supabase/tests/*.sql against the project. Each test file aborts its own transaction and reports
// "TESTS n passed, m failed: ..." in the error message.
import fs from 'node:fs'; import path from 'node:path'; import { sql } from './db_apply.mjs';
const dir = path.join(path.dirname(new URL(import.meta.url).pathname), '..', 'supabase', 'tests');
let bad = 0;
for (const f of fs.readdirSync(dir).filter(f => f.endsWith('.sql')).sort()) {
  try { await sql(fs.readFileSync(path.join(dir, f), 'utf8')); console.log(f, 'did not report'); bad++; }
  catch (e) { const m = String(e.message).match(/TESTS (\d+) passed, (\d+) failed:([^"\\]*)/);
    if (!m) { console.log(f, 'ERROR', e.message.slice(0, 600)); bad++; continue; }
    console.log(`${f}: ${m[1]} passed, ${m[2]} failed${m[3].trim() ? ' → ' + m[3].trim() : ''}`); if (+m[2]) bad++; }
}
process.exit(bad ? 1 : 0);
