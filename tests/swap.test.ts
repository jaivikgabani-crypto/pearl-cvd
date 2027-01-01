import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Swap } from '../src/components/ui';

const html = (on: boolean) => renderToStaticMarkup(createElement(Swap, { on, busy: 'Signing in…' } as Parameters<typeof Swap>[0], 'Sign in device'));

describe('Swap', () => {
  // PEARL-CVD-T (30-12-2026): Chrome's page translation moves bare text nodes into <font>; React then inserted the spinner
  // before a text node that was no longer a child (insertBefore NotFoundError on /setup). The busy text has its own element.
  it('keeps the busy text in its own element, so a translated page does not crash', () => {
    expect(html(false)).toContain('<span>Signing in…</span>');
    expect(html(true)).toContain('<span>Signing in…</span>');
  });
  // PEARL-CVD-4 (30-12-2026): the dead-tap check reads this
  it('says when it is busy', () => { expect(html(true)).toContain('aria-busy="true"'); expect(html(false)).toContain('aria-busy="false"'); });
});
