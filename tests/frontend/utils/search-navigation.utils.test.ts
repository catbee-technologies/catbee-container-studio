import { describe, expect, it } from 'vitest';
import {
  escapeSearchHtml,
  findVisibleMatchIndex,
  getSearchNavigationDirection,
  normalizeSearchMatchIndex
} from '../../../frontend/src/app/shared/utils/search-navigation.utils';

describe('search navigation utils', () => {
  it('wraps match indices across positive, negative, and empty totals', () => {
    expect(normalizeSearchMatchIndex(3, 0)).toBe(0);
    expect(normalizeSearchMatchIndex(-1, -5)).toBe(0);
    expect(normalizeSearchMatchIndex(0, 4)).toBe(0);
    expect(normalizeSearchMatchIndex(4, 4)).toBe(0);
    expect(normalizeSearchMatchIndex(-1, 4)).toBe(3);
    expect(normalizeSearchMatchIndex(-5, 4)).toBe(3);
  });

  it('determines navigation direction only on Enter', () => {
    expect(getSearchNavigationDirection({ key: 'Escape', shiftKey: false } as KeyboardEvent)).toBeNull();
    expect(getSearchNavigationDirection({ key: 'Enter', shiftKey: false } as KeyboardEvent)).toBe(1);
    expect(getSearchNavigationDirection({ key: 'Enter', shiftKey: true } as KeyboardEvent)).toBe(-1);
  });

  it('finds the first visible match intersecting the viewport with topInset', () => {
    const viewport = {
      getBoundingClientRect: () => ({ top: 100, bottom: 300 })
    } as unknown as HTMLElement;

    const elements = [
      { getBoundingClientRect: () => ({ top: 50, bottom: 110 }) }, // obscured by topInset=20 (visibleTop=120)
      { getBoundingClientRect: () => ({ top: 115, bottom: 140 }) }, // partially visible below 120
      { getBoundingClientRect: () => ({ top: 320, bottom: 350 }) } // below viewport
    ] as unknown as NodeListOf<HTMLElement>;

    const matches = [{ idx: 0 }, { idx: 1 }, { idx: 2 }];
    expect(findVisibleMatchIndex(matches, elements, m => m.idx, viewport, 20)).toBe(1);
    expect(findVisibleMatchIndex([{ idx: 0 }, { idx: 2 }], elements, m => m.idx, viewport, 20)).toBe(-1);
  });

  it('escapes HTML special characters in search snippets', () => {
    expect(escapeSearchHtml(`<a href="x&y">'test'</a>`)).toBe(
      '&lt;a href=&quot;x&amp;y&quot;&gt;&#39;test&#39;&lt;/a&gt;'
    );
  });
});
