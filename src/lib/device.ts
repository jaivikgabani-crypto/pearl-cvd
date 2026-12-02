'use client';
import { useEffect, useState } from 'react';
/** Phone/tablet (touch screen) → camera scanning; PC/desktop → barcode gun (types the code + Enter), no camera button (owner 02-12-2026). */
export function useTouch() {
  const [touch, setTouch] = useState(true);
  // the main input decides: a touch laptop with a mouse counts as desktop
  useEffect(() => { setTouch(window.matchMedia('(pointer: coarse)').matches); }, []);
  return touch;
}
