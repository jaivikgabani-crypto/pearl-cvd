'use client';
// A labelled number box: the shared NumField (docs/design-system.md), with a spoken name and a ref.
import { forwardRef } from 'react';
import { NumField } from '@/components/ui/Field';
type Props = { label: string; value: string; onChange: (v: string) => void; unit?: string; onEnter?: () => void; className?: string; placeholder?: string;
  /** spoken name when the short visible label is not enough (e.g. "B20001 weight" in a row of pieces) */ ariaLabel?: string };
const Num = forwardRef<HTMLInputElement, Props>(function Num({ ariaLabel, ...props }, ref) {
  return <NumField {...props} ref={ref} aria-label={ariaLabel} />;
});
export default Num;
