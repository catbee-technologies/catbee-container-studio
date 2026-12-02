import { describe, expect, it } from 'vitest';
import {
  parseAppReleaseNotes,
  renderReleaseNotesMarkdown
} from '../../../frontend/src/app/shared/utils/release-notes.utils';

describe('release-notes.utils', () => {
  describe('parseAppReleaseNotes', () => {
    it('returns empty structure for empty input', () => {
      expect(parseAppReleaseNotes('')).toEqual({ body: '', contributors: [] });
    });

    it('strips Downloads, Installation, Updates, Full Changelog, Contributors, and HTML comments while preserving alerts and dividers', () => {
      const raw = [
        '<!-- Release notes generated automatically -->',
        '> [!IMPORTANT]',
        '> Patch release highlights.',
        '',
        '### 🐛 Bug Fixes',
        '- Add full changelog viewer alert support.',
        '',
        '---',
        '',
        '## CatBee Container Studio v1.0.0',
        '- Thanks to all contributors for testing this release!',
        '',
        '**📋 Full Changelog**: https://github.com/catbee-technologies/catbee-container-studio/compare/v1.0.0...v1.0.1',
        '',
        '### 📦 Downloads',
        '#### 🪟 Windows',
        '- Download .exe',
        '',
        '### 🛠️ Installation',
        '> **Note:** Allow app in System Settings.',
        '',
        '### 🔄 Updates',
        'Use **Help → Check for Updates...** to update.',
        '',
        '### 👥 Contributors',
        '- **@alice**',
        '- **@bob-dev**',
        '- **@alice**'
      ].join('\r\n');

      const parsed = parseAppReleaseNotes(raw);

      expect(parsed.compareUrl).toBe(
        'https://github.com/catbee-technologies/catbee-container-studio/compare/v1.0.0...v1.0.1'
      );
      expect(parsed.contributors).toEqual(['alice', 'bob-dev']);
      for (const present of [
        '> [!IMPORTANT]',
        '- Add full changelog viewer alert support.',
        '---',
        'Thanks to all contributors for testing this release!'
      ]) {
        expect(parsed.body).toContain(present);
      }
      for (const removed of [
        'Release notes generated',
        'Download .exe',
        'Allow app in System Settings',
        'Full Changelog',
        '@alice'
      ]) {
        expect(parsed.body).not.toContain(removed);
      }
    });

    it('strips orphaned trailing separator lines left after section removal', () => {
      const raw = ['### ✨ Features', '- Feature one.', '', '---', '', '### 📦 Downloads', '- Windows installer'].join(
        '\n'
      );

      expect(parseAppReleaseNotes(raw).body).toBe('### ✨ Features\n- Feature one.');
    });

    it('extracts compareUrl when Full Changelog uses a markdown link', () => {
      const raw = [
        '### ✨ Features',
        '- Feature one.',
        '**Full Changelog**: [v1.0.0...v1.0.1](https://github.com/org/repo/compare/v1.0.0...v1.0.1)'
      ].join('\n');

      const parsed = parseAppReleaseNotes(raw);
      expect(parsed.compareUrl).toBe('https://github.com/org/repo/compare/v1.0.0...v1.0.1');
      expect(parsed.body).toBe('### ✨ Features\n- Feature one.');
    });

    it('handles long formatting prefixes without stripping feature text or fenced examples', () => {
      const formatting = '*'.repeat(4096);
      const compareUrl = 'https://github.com/org/repo/compare/v1.0.0...v1.0.1';
      const content = [
        `${formatting} A regular line`,
        '- **Full Changelog** viewer now supports alerts.',
        '- Full Changelog improvements.',
        '',
        '```markdown',
        '**Full Changelog**: https://example.com/demo',
        '### Downloads',
        '```'
      ];
      const raw = [...content, '', `> - **📋 Full Changelog:** <${compareUrl}>`].join('\n');

      expect(parseAppReleaseNotes(raw)).toEqual({ body: content.join('\n'), compareUrl, contributors: [] });
    });
  });

  describe('renderReleaseNotesMarkdown', () => {
    it('returns empty string for empty or stripped-only markdown', () => {
      expect(renderReleaseNotesMarkdown('')).toBe('');
      expect(renderReleaseNotesMarkdown('### 📦 Downloads\n- file.zip')).toBe('');
    });

    it('renders fenced code blocks without interpreting alerts or headings inside them', () => {
      const markdown = ['```markdown', '> [!IMPORTANT]', '# Not a heading', '```'].join('\n');

      expect(renderReleaseNotesMarkdown(markdown)).toBe(
        '<pre class="notes-pre"><code class="notes-code-block">&gt; [!IMPORTANT]\n# Not a heading</code></pre>'
      );
    });

    it.each([
      { marker: 'NOTE', variant: 'note', title: 'Note', icon: 'info' },
      { marker: 'tip', variant: 'tip', title: 'Tip', icon: 'lightbulb' },
      { marker: 'IMPORTANT', variant: 'important', title: 'Important', icon: 'feedback' },
      { marker: 'Warning', variant: 'warning', title: 'Warning', icon: 'warning' },
      { marker: 'CAUTION', variant: 'caution', title: 'Caution', icon: 'report' },
      { marker: 'INFO', variant: 'note', title: 'Info', icon: 'info' },
      { marker: 'SUCCESS', variant: 'tip', title: 'Success', icon: 'check_circle' },
      { marker: 'DANGER', variant: 'caution', title: 'Danger', icon: 'report' },
      { marker: 'ERROR', variant: 'caution', title: 'Error', icon: 'error' }
    ])('renders $marker alert as $variant', ({ marker, variant, title, icon }) => {
      const html = renderReleaseNotesMarkdown(`> [!${marker}]\n> Alert body for ${marker}.`);
      expect(html).toContain(`<div class="notes-alert notes-alert-${variant}" role="note" aria-label="${title}">`);
      expect(html).toContain(`<span class="mat-icon-filled notes-alert-icon" aria-hidden="true">${icon}</span>`);
      expect(html).toContain(`<span class="notes-alert-title">${title}</span>`);
      expect(html).toContain(`<p class="notes-p">Alert body for ${marker}.</p>`);
    });

    it('renders v1.0.1 IMPORTANT and WARNING alert blocks with trailing backslashes', () => {
      const html = renderReleaseNotesMarkdown(
        [
          '> [!IMPORTANT]',
          '> This patch restores in-app update checks. The full 1.0 release highlights are included below for anyone upgrading from an earlier version.',
          '> If in-app updates fail in `v1.0.0`, download and install `v1.0.1` manually using the download links below.\\',
          '',
          '> [!WARNING]',
          '> In-app update checks can fail in `v1.0.0`. Please use [CatBee Container Studio v1.0.1](https://github.com/catbee-technologies/catbee-container-studio/releases/tag/v1.0.1).',
          '> If you already have `v1.0.0` installed, download and install `v1.0.1` manually to restore in-app updates.\\'
        ].join('\n')
      );

      for (const fragment of [
        '<div class="notes-alert notes-alert-important" role="note" aria-label="Important">',
        '<span class="mat-icon-filled notes-alert-icon" aria-hidden="true">feedback</span>',
        '<span class="notes-alert-title">Important</span>',
        'earlier version.<br>If in-app updates fail in <code class="notes-code">v1.0.0</code>, download and install <code class="notes-code">v1.0.1</code> manually using the download links below.</p>',
        '<div class="notes-alert notes-alert-warning" role="note" aria-label="Warning">',
        '<span class="mat-icon-filled notes-alert-icon" aria-hidden="true">warning</span>',
        '<span class="notes-alert-title">Warning</span>',
        '<a href="https://github.com/catbee-technologies/catbee-container-studio/releases/tag/v1.0.1">CatBee Container Studio v1.0.1</a>.',
        'restore in-app updates.</p>'
      ]) {
        expect(html).toContain(fragment);
      }
      expect(html).not.toContain('\\');
      expect(html).not.toContain('&gt;');
    });

    it('supports italic, bold, bold-italic, strikethrough, and protects snake_case identifiers', () => {
      expect(
        renderReleaseNotesMarkdown(
          '*No user-facing changes in this release.* Use __bold__, _italic_, ***both***, **bold *and italic* inside**, ~~old~~, and `docker_host_ip` or app_version_tag.'
        )
      ).toBe(
        '<p class="notes-p"><em class="notes-em">No user-facing changes in this release.</em> Use <strong class="notes-strong">bold</strong>, <em class="notes-em">italic</em>, <em class="notes-em"><strong class="notes-strong">both</strong></em>, <strong class="notes-strong">bold <em class="notes-em">and italic</em> inside</strong>, <del class="notes-del">old</del>, and <code class="notes-code">docker_host_ip</code> or app_version_tag.</p>'
      );
    });

    it('supports inline marker text, multi-paragraph alerts, lists inside alerts, and back-to-back alerts', () => {
      const sections = renderReleaseNotesMarkdown(
        '> [!NOTE] Inline alert text.\n> \\\n> Second paragraph:\n> - First step\n> - Second step\n> [!CAUTION]\n> Immediate follow-up alert.'
      ).split('<div class="notes-alert ');

      expect(sections).toHaveLength(3);
      expect(sections[1]).toContain('<p class="notes-p">Inline alert text.</p>');
      expect(sections[1]).toContain(
        '<p class="notes-p">Second paragraph:</p><ul class="notes-list">\n<li>First step</li>\n<li>Second step</li>\n</ul>'
      );
      expect(sections[2]).toMatch(/^notes-alert-caution[\s\S]*<p class="notes-p">Immediate follow-up alert\.<\/p>/);
    });

    it('renders regular blockquotes and nested blockquotes cleanly', () => {
      expect(
        renderReleaseNotesMarkdown(
          '> **Note:** Run the quarantine command:\n> `xattr -d com.apple.quarantine "/Applications/CatBee Container Studio.app"`\n>\n> > Nested quote line.'
        )
      ).toBe(
        '<blockquote class="notes-blockquote">' +
          '<p class="notes-p"><strong class="notes-strong">Note:</strong> Run the quarantine command:<br><code class="notes-code">xattr -d com.apple.quarantine &quot;/Applications/CatBee Container Studio.app&quot;</code></p>' +
          '<blockquote class="notes-blockquote"><p class="notes-p">Nested quote line.</p></blockquote>' +
          '</blockquote>'
      );
    });

    it('protects code spans and escapes HTML while preventing XSS', () => {
      const html = renderReleaseNotesMarkdown(
        'Use `**literal**`, `https://example.com`, ``nested `backtick` code``, and \\\\`escaped_backslash_before_code`.\nHandle <null> & <script>alert(1)</script> & [bad](javascript:alert(1)).'
      );

      expect(html).toContain(
        '<code class="notes-code">**literal**</code>, <code class="notes-code">https://example.com</code>, <code class="notes-code">nested `backtick` code</code>, and \\<code class="notes-code">escaped_backslash_before_code</code>.'
      );
      expect(html).toContain(
        '&lt;null&gt; &amp; &lt;script&gt;alert(1)&lt;/script&gt; &amp; [bad](javascript:alert(1)).'
      );
      expect(html).not.toContain('href="javascript:');
      expect(html).not.toContain('<null>');
      expect(html).not.toContain('<script>');
    });

    it('handles markdown links, formatted labels, autolinks, balanced-paren bare URLs, and incomplete links', () => {
      const renderedLines = renderReleaseNotesMarkdown(
        'Link [**v1.0.1**](https://example.com/a_b) and [`tag`](https://example.com/tag).\n' +
          'Autolink <https://example.com/auto?x=1&y=2>.\n' +
          'Bare (https://en.wikipedia.org/wiki/Docker_(software)) and trailing https://example.com.\n' +
          'Incomplete [label](https://example.com/incomplete'
      ).split('<br>');

      expect(renderedLines).toEqual([
        '<p class="notes-p">Link <a href="https://example.com/a_b"><strong class="notes-strong">v1.0.1</strong></a> and <a href="https://example.com/tag"><code class="notes-code">tag</code></a>.',
        'Autolink <a href="https://example.com/auto?x=1&amp;y=2">https://example.com/auto?x=1&amp;y=2</a>.',
        'Bare (<a href="https://en.wikipedia.org/wiki/Docker_(software)">https://en.wikipedia.org/wiki/Docker_(software)</a>) and trailing <a href="https://example.com">https://example.com</a>.',
        'Incomplete [label](<a href="https://example.com/incomplete">https://example.com/incomplete</a></p>'
      ]);
    });

    it('preserves escaped link and image attributes inside alerts', () => {
      const html = renderReleaseNotesMarkdown(
        '> [!TIP]\n' +
          '> [**Release guide**](https://example.com/docs?version=1&theme=dark "Docs > setup > finish")\n' +
          '> ![Build > test > ship](https://example.com/logo.png "Studio > logo")\n' +
          '> ![Local file](./logo.png)'
      );

      expect(html).toContain(
        '<a href="https://example.com/docs?version=1&amp;theme=dark" title="Docs &gt; setup &gt; finish"><strong class="notes-strong">Release guide</strong></a>'
      );
      expect(html).toContain(
        '<img src="https://example.com/logo.png" alt="Build &gt; test &gt; ship" title="Studio &gt; logo">'
      );
      expect(html).toContain('![Local file](./logo.png)');
    });

    it('renders headings, horizontal rules, ordered lists, nested lists, and task lists', () => {
      const html = renderReleaseNotesMarkdown(
        '# Title\n## Subtitle\n### ✨ Features\n#### Details\n- **Engine:**\n  - Fix startup\n- [x] Completed check\n- [ ] Pending check\n\n---\n\n3. Third step\n4. Fourth step'
      );

      expect(html).toMatch(/<h3 class="notes-heading-1">Title<\/h3>\s*<h4 class="notes-heading-2">Subtitle<\/h4>/);
      expect(html).toContain(
        '<div class="release-section-badge-wrapper"><span class="release-section-badge">✨ Features</span></div>'
      );
      expect(html).toContain('<h6 class="notes-heading-4">Details</h6>');
      expect(html).toContain('<ul class="notes-list">');
      expect(html).toContain('<ul class="notes-sublist">');
      expect(html).toContain(
        '<li class="notes-task-item"><span class="notes-task-box is-checked" aria-hidden="true"></span><span class="notes-task-label">Completed check</span></li>'
      );
      expect(html).toContain(
        '<li class="notes-task-item"><span class="notes-task-box" aria-hidden="true"></span><span class="notes-task-label">Pending check</span></li>'
      );
      expect(html).toMatch(/<hr class="notes-hr">\s*<ol class="notes-ol" start="3">/);
    });

    it('renders GFM tables with alignments, inline code pipes, and escaped pipes', () => {
      const tables = renderReleaseNotesMarkdown(
        '| Feature | Code | Notes |\n| :--- | :---: | ---: |\n| Alerts | `a | b` | One \\| Two |\n\n| `x | y` | Notes |\n| --- | --- |\n| Code | Explanation |\n\nAfter the table.'
      ).split('<div class="notes-table-wrapper"><table>');

      expect(tables).toHaveLength(3);
      expect(tables[1]).toContain('<th class="notes-align-left">Feature</th>');
      expect(tables[1]).toContain('<th class="notes-align-center">Code</th>');
      expect(tables[1]).toContain('<th class="notes-align-right">Notes</th>');
      expect(tables[1]).toContain('<td class="notes-align-center"><code class="notes-code">a | b</code></td>');
      expect(tables[1]).toContain('<td class="notes-align-right">One | Two</td>');
      expect(tables[2]).toContain('<th><code class="notes-code">x | y</code></th>');
      expect(tables[2]).toContain('<p class="notes-p">After the table.</p>');
    });
  });
});
