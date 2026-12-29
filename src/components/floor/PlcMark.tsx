/** the quiet mark on hours read from the machine's own log (0200): everything else is counted from the Start / Stop times */
export default function PlcMark() {
  return <span title="From the machine's own log" aria-label="from the machine's log" className="ml-1 rounded bg-slate-500/10 px-1 py-px align-middle text-[10px] font-semibold tracking-wide text-slate-600">PLC</span>;
}
