// CSV downloads open in Excel, which runs a cell that starts with = + - @ as a formula (01-01-2027). Text like that gets a leading ' ;
// plain numbers, also below zero, stay numbers.
export const csvCell = (v: unknown) => { const s = String(v ?? ''); const t = /^[\t\r\n ]*[=+\-@]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s) ? `'${s}` : s; return `"${t.replace(/"/g, '""')}"`; };
export const csvText = (rows: unknown[][]) => rows.map((r) => r.map(csvCell).join(',')).join('\n');
