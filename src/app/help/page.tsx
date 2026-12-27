'use client';
import { Page } from '@/components/ui';
import { useSession } from '@/lib/session';

// Short, plain steps for training floor staff. Each card shows only if the person may do that task.
const TASKS: { title: string; need?: string; steps: string[] }[] = [
  { title: 'Start your work on a phone', steps: ['Tap your name.', 'Type your 4-digit PIN.', 'When you finish, tap your name at the top → Switch, so the next person uses their own PIN.'] },
  { title: 'Take readings (every round)', need: 'floor.reading', steps: ['On Machines, tap the black "Readings round" bar (or tap any green running machine).',
    'The last values are already filled. Change only what is different.', 'Tap 📷 to add photos inside the machine.', 'Tap "Save & next" — the next machine opens by itself.'] },
  { title: 'End a cycle', need: 'floor.end_cycle', steps: ['Open the running machine (or tap "End cycle" on the reading screen).', 'Choose the reason, type each cell\'s final height (Enter jumps to the next cell).',
    'Type chocolate weight and size, take the result photo.', 'Check the growth number shown, then sign with your PIN.'] },
  { title: 'Cleaning checklist', need: 'floor.checklist', steps: ['Open a machine showing "Prep needed".', 'Tap each step when it is done → sign with PIN (a supervisor can sign their step).', 'After step 8 the machine is "Available".'] },
  { title: 'Make a batch (same height)', need: 'floor.load_batch', steps: ['Batches → Make a batch. It gets a number like P1002 and waits for a machine.', 'Pieces back from polish stand on top. "Add 32 closest" puts a whole group on the holder: the pieces closest in height, lowest in the centre. Or tap + for one piece, or Scan the labels one after the other.',
    '"H ±0.10" shows only pieces of the same height as the holder; tap again for ±0.20. Undo takes back the last step.', 'Take the plotting photo and Save once. The PIN screen shows the final numbers.'] },
  { title: 'Start a cycle', need: 'floor.start_cycle', steps: ['Open a cleaned ("Available") machine → Start cycle, and pick which batch goes in. Or open the batch in Batches → tap a free machine.',
    'The batch number is P + a running number (P1002) and stays the same on every machine. When a cycle ends the machine is freed and the batch waits in Batches for its next cycle on any machine.', 'Run number and time are filled. If you enter it late, write why.', 'Take the plotting photo, sign with PIN.'] },
  { title: 'Send to laser', need: 'laser.issue', steps: ['Laser → a chocolate under "Waiting for laser" (or Issue). Tap the usual group (Side DLC + Separate + Facing, the same + Seed Remove, or Slicing + Facing), or tick the processes one by one.', 'Facing: the required post-facing height starts at the average of the picked pieces; change it if needed. Slicing: type the expected slices too.', 'Type or scan the code on the label (like C527 or B20001).', 'Choose the operator (or outside party). Only you enter your PIN. The piece is locked until it comes back.'] },
  { title: 'Laser: enter work & send', need: 'laser.receive', steps: ['Only the laser enters it. Laser → tap the job → Enter work & send.', 'What to do and the target stay on top while you scroll. Only separated: one height for each piece. Faced, seed removed or sliced: pre-facing AND post-facing height of each. ONE total ct. Hold a cracked piece (tap OK or REJECT) and weigh it on its own.',
    'Slicing: set the slices achieved, then both heights of each slice. Seed removed: both heights of the block AND of its seed, two packets.', 'Take the group photo with every piece in it. Always needed.', 'Choose Polish or Lab Office Vault, sign with your PIN. They check the photo, ct and heights, then accept with theirs. Not faced: Lab Office Vault only.',
    'Turned back? It is on top of Laser with the reason: Correct & send again.'] },
  { title: 'Send to polish', need: 'polish.supervise', steps: ['Polish → a batch under "Waiting for polish", or Issue and scan seeds / blocks from stock.', 'Choose the side for the whole job: Growth side (usual after a cycle), Seed side (dull seed side) or Both sides (thin seed plates before cycle 1). Change a single piece in the list if it differs.', 'Choose who takes it, sign with your PIN.', 'It comes back from polish on top of Today: check the group photo, pieces, ct and heights, then accept with your PIN, or turn it back with the reason.'] },
  { title: 'Polish: enter work & send', need: 'polish.work', steps: ['Only polish enters it. Polish → tap the job → Enter work & send to Lab.', 'Initial H is filled in: change it if you measured something else. Dia # is optional and only for you.', 'Height after polish, one piece at a time. Hold a damaged piece: tap OK or REJECT.', 'Weigh all pieces together for the total ct, and take the group photo with every piece in it. Then your PIN.', 'Turned back? It is on top of Polish with the reason: Correct & send again.'] },
  { title: 'Find any piece', need: 'stock.view', steps: ['Tap Scan and point the camera at the barcode, or type the short code (S3684 / B3462 / C527).', 'You see where it came from, every step, and photos.'] },
  { title: 'Buy seeds and print labels', need: 'stock.purchase', steps: ['Stock → + Purchase seeds / blocks / moly.', 'Add seed rows, paste from Excel, or Upload Excel (Download Template (.xlsx) first). Size is picked from the height.', 'Photos named 1.jpg, 2.jpg … : Bulk Import Images puts each on its row (S10-0001.jpg).', 'Save → Print labels on the TSC printer (50 × 30 mm).'] },
  { title: 'What the coloured sync button means', steps: ['Green "Synced": everything is saved on the server.', 'Grey "Offline · 3 waiting": no internet. Keep working — it is saved on the phone and sends itself later.',
    'Red "needs review": the server refused an entry. Tap it to see why and tell your supervisor.'] },
];

export default function Help() {
  const { can } = useSession();
  return (
    <Page title="Help" back="/more" sub="How to do each task">
      {TASKS.filter((t) => !t.need || can(t.need)).map((t) => (
        <section key={t.title} className="rounded-2xl bg-white p-4 shadow-sm">
          <h2 className="mb-2 text-lg font-bold">{t.title}</h2>
          <ol className="space-y-2">{t.steps.map((s, i) => (
            <li key={i} className="flex gap-3"><span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-slate-900 text-sm font-bold text-white">{i + 1}</span><span className="pt-0.5">{s}</span></li>))}</ol>
        </section>))}
    </Page>
  );
}
