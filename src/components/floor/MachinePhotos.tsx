'use client';
import { usePinGate } from '@/components/SignOff';
import { useState } from 'react';
import PhotoInput from '@/components/PhotoInput';
import { act, type Machine } from '@/lib/floor';
import type { PhotoRef } from '@/lib/photos';
import { useSession } from '@/lib/session';

const SLOTS: [kind: string, label: string][] = [['front', 'Front'], ['left_top', 'Left top'], ['left_bottom', 'Left bottom'],
  ['right_top', 'Right top'], ['right_bottom', 'Right bottom'], ['back_top', 'Back top']];

export default function MachinePhotos({ m, done }: { m: Machine; done: () => void }) {
  const { person } = useSession(); const { gate, pinEl } = usePinGate();
  const [p, setP] = useState<Record<string, PhotoRef[]>>({});
  const all = Object.values(p).flat();
  if (!person) return null;
  return (
    <div className="space-y-3">
      <h2 className="text-lg font-bold">Machine photos · {m.code}</h2>
      <div className="grid grid-cols-2 gap-4 rounded-2xl bg-white p-4 shadow-sm">
        {SLOTS.map(([k, label]) => <PhotoInput key={k} label={label} kind={k} info={{ title: `${label} of the machine`, process: 'Machine photos', machine: m.code, by: person.name }} value={p[k] ?? []} onChange={(v) => setP((s) => ({ ...s, [k]: v }))} />)}
      </div>
      <button disabled={!all.length} onClick={() => gate(`Save photos ${m.code}`, async () => { await act('machine.photos', { machine_id: m.id, photos: all }, person.id); done(); })}
              className="h-14 w-full rounded-2xl btn-liquid text-lg font-semibold disabled:opacity-40">Save {all.length} photo{all.length === 1 ? '' : 's'}</button>
      {pinEl}
    </div>
  );
}
