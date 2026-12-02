'use client';
import { useEffect, useState } from 'react';
/** Phone/tablet (touch screen) → camera scanning; PC/desktop → barcode gun (types the code + Enter), no camera button (owner 02-12-2026). */
export function useTouch() {
  const [touch, setTouch] = useState<boolean | null>(null);   // null = not known yet (first moment) → show neither camera nor gun hint
  // phone/tablet = Android, iPhone, iPad (iPadOS says "Macintosh" but has multi-touch); Windows/Mac/Linux computers → barcode gun, even with a touch screen
  useEffect(() => {
    const ua = navigator.userAgent;
    setTouch(/Android|iPhone|iPad|iPod|Mobile/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1));
  }, []);
  return touch;
}
