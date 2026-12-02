import { describe, expect, it } from 'vitest';
import {
  parseAppReleaseNotes,
  renderReleaseNotesMarkdown
} from '../../../frontend/src/app/shared/utils/release-notes.utils';

describe('release notes utils', () => {
  describe('parseAppReleaseNotes', () => {
    it('returns empty structure for empty input', () => {
      expect(parseAppReleaseNotes('')).toEqual({ body: '', contributors: [] });
    });

    it('strips non-app sections, extracts compare URL and unique contributors, and normalizes CRLF', () => {
      const raw = [
        '### ✨ Features',
        '- Added **Pin Containers** (`v1.1.0`)',
        'Use **Help → Check for Updates...** to upgrade.',
        '---',
        '### 📦 Downloads',
        '- CatBee-Setup.exe',
        '### 🛠️ Installation',
        '- Run installer',
        '### 🔄 Updates',
        '- Auto-updates supported',
        '### 👥 Contributors',
        '- @alice made their first contribution',
        '- @bob-dev fixed a bug',
        '- @alice updated docs',
        '**Full Changelog**: https://github.com/catbee-technologies/catbee-container-studio/compare/v1.0.0...v1.1.0'
      ].join('\r\n');

      const parsed = parseAppReleaseNotes(raw);
      expect(parsed.compareUrl).toBe(
        'https://github.com/catbee-technologies/catbee-container-studio/compare/v1.0.0...v1.1.0'
      );
      expect(parsed.contributors).toEqual(['alice', 'bob-dev']);
      expect(parsed.body).toBe('### ✨ Features\n- Added **Pin Containers** (`v1.1.0`)');
    });
  });

  describe('renderReleaseNotesMarkdown', () => {
    it('returns empty string for empty or stripped-only markdown', () => {
      expect(renderReleaseNotesMarkdown('')).toBe('');
      expect(renderReleaseNotesMarkdown('### 📦 Downloads\n- file.zip')).toBe('');
    });

    it('renders headings, bold, inline code, links, nested sublists, and escapes HTML', () => {
      const markdown = [
        '# Major Release',
        '## Highlights',
        '### 🚀 What’s New',
        '#### Details',
        '- Added **search** with `Ctrl+F` and <script>alert(1)</script>',
        '  - Nested item with [docs](https://example.com/docs)',
        '  * Second nested item with bare https://example.com/info',
        '- Unclosed link [broken](https://example.com/partial'
      ].join('\n');

      const html = renderReleaseNotesMarkdown(markdown);
      expect(html).not.toContain('<script>');
      expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
      expect(html).toContain('<h3 class="notes-heading-1">Major Release</h3>');
      expect(html).toContain('<h4 class="notes-heading-2">Highlights</h4>');
      expect(html).toContain(
        '<div class="release-section-badge-wrapper"><span class="release-section-badge">🚀 What’s New</span></div>'
      );
      expect(html).toContain('<h6 class="notes-heading-4">Details</h6>');
      expect(html).toContain('<strong class="notes-strong">search</strong>');
      expect(html).toContain('<code class="notes-code">Ctrl+F</code>');
      expect(html).toContain('<ul class="notes-list">');
      expect(html).toContain('<ul class="notes-sublist">');
      expect(html).toContain('<a href="https://example.com/docs" class="notes-link">docs</a>');
      expect(html).toContain('<a href="https://example.com/info" class="notes-link">https://example.com/info</a>');
      expect(html).toContain(
        '<a href="https://example.com/partial" class="notes-link">https://example.com/partial</a>'
      );
    });
  });
});
