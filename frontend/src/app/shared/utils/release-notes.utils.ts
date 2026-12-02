import { Lexer, Marked, Renderer, Tokenizer, type Token, type Tokens } from 'marked';

/**
 * Structured model for parsed release notes
 */
export interface ParsedReleaseNotes {
  /** Cleaned body markdown containing only categorized change sections */
  body: string;
  /** Full comparison changelog URL if found (e.g. https://github.com/.../compare/v0.6.0...v1.0.0-alpha.0) */
  compareUrl?: string;
  /** GitHub username handles for release contributors */
  contributors: string[];
}

type AlertVariant = 'note' | 'tip' | 'important' | 'warning' | 'caution';

interface AlertConfig {
  variant: AlertVariant;
  title: string;
  icon: string;
}

const ALERT_CONFIG: Record<string, AlertConfig> = {
  NOTE: { variant: 'note', title: 'Note', icon: 'info' },
  INFO: { variant: 'note', title: 'Info', icon: 'info' },
  TIP: { variant: 'tip', title: 'Tip', icon: 'lightbulb' },
  SUCCESS: { variant: 'tip', title: 'Success', icon: 'check_circle' },
  IMPORTANT: { variant: 'important', title: 'Important', icon: 'feedback' },
  WARNING: { variant: 'warning', title: 'Warning', icon: 'warning' },
  CAUTION: { variant: 'caution', title: 'Caution', icon: 'report' },
  DANGER: { variant: 'caution', title: 'Danger', icon: 'report' },
  ERROR: { variant: 'caution', title: 'Error', icon: 'error' }
};

const ALERT_MARKER_REGEX = /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION|INFO|SUCCESS|DANGER|ERROR)\](?:\s+(.*))?$/i;
const FENCE_START_REGEX = /^[ \t]{0,3}(`{3,}|~{3,})/;
const HEADING_PREFIX_REGEX = /^ {0,3}(#{1,6})[ \t]/;
const HIDDEN_SECTIONS = new Set(['downloads', 'installation', 'updates']);

function getFence(line: string): string | undefined {
  const match = FENCE_START_REGEX.exec(line);
  if (!match) return undefined;
  const fence = match[1];
  return fence.startsWith('`') && line.includes('`', match[0].length) ? undefined : fence;
}

function isFenceClose(line: string, fence: string): boolean {
  const trimmed = line.trimStart();
  return line.length - trimmed.length <= 3 && trimmed.startsWith(fence) && !trimmed.trimEnd().replaceAll(fence[0], '');
}

function advanceFence(
  line: string,
  fence: string | undefined
): { nextFence: string | undefined; insideFence: boolean } {
  if (fence) {
    return { nextFence: isFenceClose(line, fence) ? undefined : fence, insideFence: true };
  }
  const opened = getFence(line);
  return { nextFence: opened, insideFence: Boolean(opened) };
}

function countCharRun(text: string, start: number, char: string): number {
  let end = start;
  while (end < text.length && text[end] === char) end++;
  return end - start;
}

function nextBacktickState(openTicks: number, count: number): number {
  if (openTicks === 0) return count;
  return count === openTicks ? 0 : openTicks;
}

function stripLineHtmlComments(line: string, initialInComment: boolean): { cleanedLine: string; inComment: boolean } {
  let cleanedLine = '';
  let i = 0;
  let openTicks = 0;
  let inComment = initialInComment;

  if (inComment) {
    const endIdx = line.indexOf('-->');
    if (endIdx === -1) return { cleanedLine: '', inComment: true };
    inComment = false;
    i = endIdx + 3;
  }

  while (i < line.length) {
    if (line[i] === '`') {
      const count = countCharRun(line, i, '`');
      openTicks = nextBacktickState(openTicks, count);
      cleanedLine += line.slice(i, i + count);
      i += count;
    } else if (openTicks === 0 && line.startsWith('<!--', i)) {
      const endIdx = line.indexOf('-->', i + 4);
      if (endIdx === -1) return { cleanedLine, inComment: true };
      i = endIdx + 3;
    } else {
      cleanedLine += line[i];
      i++;
    }
  }

  return { cleanedLine, inComment };
}

/**
 * Strips HTML comments outside fenced code blocks and inline backtick spans.
 */
function stripHtmlCommentsOutsideCode(markdown: string): string {
  const out: string[] = [];
  let activeFence: string | undefined;
  let inComment = false;

  for (const line of markdown.split('\n')) {
    if (!inComment) {
      const fenceState = advanceFence(line, activeFence);
      activeFence = fenceState.nextFence;
      if (fenceState.insideFence) {
        out.push(line);
        continue;
      }
    }

    const stripped = stripLineHtmlComments(line, inComment);
    inComment = stripped.inComment;
    if (!inComment || stripped.cleanedLine.length > 0) {
      out.push(stripped.cleanedLine);
    }
  }

  return out.join('\n');
}

function stripMetadataPrefix(line: string): string {
  let index = 0;
  while (index < line.length) {
    const char = line[index];
    if (char === ' ' || char === '\t' || char === '-' || char === '+' || char === '>' || char === '#' || char === '*') {
      index++;
    } else {
      break;
    }
  }
  return line.slice(index).replace(/^[^\w\s*#]+[ \t]*/, '');
}

function headingTitle(line: string, prefixLength: number): string {
  const title = line.slice(prefixLength).trim();
  let end = title.length;
  while (end > 0 && title[end - 1] === '#') end--;
  return end < title.length && (end === 0 || /[ \t]/.test(title[end - 1])) ? title.slice(0, end).trimEnd() : title;
}

function fullChangelogMetadata(line: string): { compareUrl?: string } | undefined {
  const label = 'full changelog';
  const candidate = stripMetadataPrefix(line);
  if (candidate.slice(0, label.length).toLowerCase() !== label) return;

  let suffix = candidate.slice(label.length);
  if (suffix.startsWith('**')) suffix = suffix.slice(2);
  suffix = suffix.trimStart();
  if (!suffix) return {};
  if (!':—-'.includes(suffix[0])) return;

  const value = suffix
    .slice(1)
    .trimStart()
    .replace(/^\*\*[ \t]*/, '');
  const link = Lexer.lexInline(value).find(token => token.type === 'link') as Tokens.Link | undefined;
  return link && isWebUrl(link.href) ? { compareUrl: link.href } : {};
}

type ReleaseSection = 'body' | 'hidden' | 'contributors';

interface ReleaseNotesParseState {
  body: string[];
  contributors: Set<string>;
  compareUrl?: string;
  section: ReleaseSection;
  fence?: string;
}

function collectContributorHandles(line: string, contributors: Set<string>): void {
  for (const match of line.matchAll(/@([a-zA-Z0-9](?:[a-zA-Z0-9]|-(?=[a-zA-Z0-9])){0,38})\b/g)) {
    contributors.add(match[1]);
  }
}

function classifyHeadingSection(line: string, current: ReleaseSection): { section: ReleaseSection; consumed: boolean } {
  const heading = HEADING_PREFIX_REGEX.exec(line);
  const title = heading ? headingTitle(line, heading[0].length) : undefined;
  let section = current;
  if (heading && heading[1].length <= 3) {
    section = HIDDEN_SECTIONS.has(stripMetadataPrefix(title ?? '').toLowerCase()) ? 'hidden' : 'body';
  }
  if (section === 'hidden') return { section, consumed: true };

  const contributorTitle = title ?? (/^[ \t]*(?:\*\*|👥)/u.test(line) ? line : '');
  if (/^contributors(?:[ \t]*\*\*)?[ \t]*$/i.test(stripMetadataPrefix(contributorTitle))) {
    return { section: 'contributors', consumed: true };
  }
  return { section, consumed: false };
}

function processReleaseNotesLine(line: string, state: ReleaseNotesParseState): void {
  const fenceState = advanceFence(line, state.fence);
  state.fence = fenceState.nextFence;
  if (fenceState.insideFence) {
    if (state.section === 'body') state.body.push(line);
    return;
  }

  const next = classifyHeadingSection(line, state.section);
  state.section = next.section;
  if (next.consumed) return;

  const changelog = fullChangelogMetadata(line);
  if (changelog) {
    state.compareUrl ??= changelog.compareUrl;
    return;
  }
  if (state.section === 'contributors') {
    collectContributorHandles(line, state.contributors);
    return;
  }

  const content = line.replace(/Use[ \t]+\*\*Help[ \t]*→[ \t]*Check for Updates\.\.\.\*\*[^.]*\.?/gi, '');
  if (content.trim() || state.body.at(-1)?.trim()) state.body.push(content);
}

/**
 * Extracts release metadata and removes sections displayed separately in the updater.
 */
export function parseAppReleaseNotes(rawMarkdown: string): ParsedReleaseNotes {
  if (!rawMarkdown) return { body: '', contributors: [] };

  const markdown = stripHtmlCommentsOutsideCode(rawMarkdown.replaceAll('\r\n', '\n').replaceAll('\r', '\n'));
  const state: ReleaseNotesParseState = { body: [], contributors: new Set(), section: 'body' };

  for (const line of markdown.split('\n')) {
    processReleaseNotesLine(line, state);
  }

  const isContent = (line: string) => line.trim() && !/^[-*_]{3,}$/.test(line.trim());
  const start = state.body.findIndex(isContent);
  let end = state.body.length;
  while (end > 0 && !isContent(state.body[end - 1])) end--;
  return {
    body: start === -1 ? '' : state.body.slice(start, end).join('\n').trim(),
    compareUrl: state.compareUrl,
    contributors: [...state.contributors]
  };
}

function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

const isWebUrl = (url: string): boolean => /^https?:\/\//i.test(url);

function renderAlert(config: AlertConfig, body: string): string {
  return (
    `<div class="notes-alert notes-alert-${config.variant}" role="note" aria-label="${config.title}">` +
    `<div class="notes-alert-header"><span class="mat-icon-filled notes-alert-icon" aria-hidden="true">${config.icon}</span>` +
    `<span class="notes-alert-title">${config.title}</span></div>` +
    (body ? `<div class="notes-alert-body">${body}</div>` : '') +
    '</div>'
  );
}

// Studio accepts consecutive alerts in a quote and treats a lone backslash as a paragraph separator.
function splitQuote(text: string): { config?: AlertConfig; lines: string[] }[] {
  const sections: { config?: AlertConfig; lines: string[] }[] = [{ lines: [] }];
  let current = sections[0];
  let fence: string | undefined;

  for (const line of text.split('\n')) {
    const fenceState = advanceFence(line, fence);
    fence = fenceState.nextFence;
    if (fenceState.insideFence) {
      current.lines.push(line);
      continue;
    }
    const marker = ALERT_MARKER_REGEX.exec(line.trim());
    if (marker) {
      const firstLine = marker[2] ? [marker[2]] : [];
      current = { config: ALERT_CONFIG[marker[1].toUpperCase()], lines: firstLine };
      sections.push(current);
    } else {
      current.lines.push(line.trim() === '\\' ? '' : line);
    }
  }
  return sections;
}

function escapeTableCodePipes(line: string): string {
  if (!line.includes('`') || !line.includes('|')) return line;
  return Lexer.lexInline(line)
    .map(token => {
      if (token.type !== 'codespan') return token.raw;
      let escaped = false;
      let result = '';
      for (const char of token.raw) {
        result += char === '|' && !escaped ? '\\|' : char;
        escaped = char === '\\' && !escaped;
      }
      return result;
    })
    .join('');
}

const nestedLists = new WeakSet<Token>();
const releaseMarkdown = new Marked({
  gfm: true,
  breaks: true,
  tokenizer: {
    // GFM requires table pipes to be escaped even inside code spans. Keep accepting the older Studio syntax.
    table(source) {
      const headerEnd = source.indexOf('\n');
      if (headerEnd === -1) return false;
      const header = source.slice(0, headerEnd);
      if (!header.includes('|')) return false;

      const escapedHeader = escapeTableCodePipes(header);
      const headerEscapes = escapedHeader.length - header.length;
      const table = Tokenizer.prototype.table.call(
        this,
        headerEscapes ? escapedHeader + source.slice(headerEnd) : source
      );
      if (!table) return;

      const normalized = table.raw.split('\n').map(escapeTableCodePipes).join('\n');
      const result = normalized === table.raw ? table : (Tokenizer.prototype.table.call(this, normalized) ?? table);
      // Marked advances through the original source using the length of the raw token.
      result.raw = source.slice(0, table.raw.length - headerEscapes);
      return result;
    }
  },
  renderer: {
    heading({ depth, tokens }) {
      const content = this.parser.parseInline(tokens);
      if (depth === 3) {
        return `<div class="release-section-badge-wrapper"><span class="release-section-badge">${content}</span></div>`;
      }
      const level = Math.min(depth + 2, 6);
      return `<h${level} class="notes-heading-${depth}">${content}</h${level}>`;
    },
    paragraph({ tokens }) {
      const last = tokens.at(-1);
      if (last?.type === 'text' && last.text.endsWith('\\') && !last.text.endsWith('\\\\')) {
        // Older releases leave a line-break marker at the very end of a paragraph.
        tokens = [...tokens.slice(0, -1), { ...last, text: last.text.slice(0, -1) }];
      }
      return `<p class="notes-p">${this.parser.parseInline(tokens)}</p>`;
    },
    br: () => '<br>',
    hr: () => '<hr class="notes-hr">',
    html: ({ raw }) => (/^<br[ \t]*\/?>$/i.test(raw.trim()) ? '<br>' : escapeHtml(raw)),
    strong({ tokens }) {
      return `<strong class="notes-strong">${this.parser.parseInline(tokens)}</strong>`;
    },
    em({ tokens }) {
      return `<em class="notes-em">${this.parser.parseInline(tokens)}</em>`;
    },
    del({ tokens }) {
      return `<del class="notes-del">${this.parser.parseInline(tokens)}</del>`;
    },
    codespan: ({ text }) => `<code class="notes-code">${escapeHtml(text)}</code>`,
    code: ({ text }) => `<pre class="notes-pre"><code class="notes-code-block">${escapeHtml(text)}</code></pre>`,
    link: ({ href, raw }) => (isWebUrl(href) ? false : escapeHtml(raw)),
    image: ({ href, raw }) => (isWebUrl(href) ? false : escapeHtml(raw)),
    blockquote({ text, tokens }) {
      const sections = splitQuote(text);
      if (sections.length === 1 && !text.split('\n').some(line => line.trim() === '\\')) {
        return `<blockquote class="notes-blockquote">${this.parser.parse(tokens)}</blockquote>`;
      }
      return sections
        .map(({ config, lines }) => {
          const body = this.parser.parse(releaseMarkdown.lexer(lines.join('\n').trim()));
          if (config) return renderAlert(config, body);
          return body ? `<blockquote class="notes-blockquote">${body}</blockquote>` : '';
        })
        .join('\n')
        .trim();
    },
    list(token) {
      const { ordered, start, items } = token;
      const tag = ordered ? 'ol' : 'ul';
      let listClass = ordered ? 'notes-ol' : 'notes-list';
      if (nestedLists.has(token)) {
        listClass = ordered ? 'notes-sublist notes-ol' : 'notes-sublist';
      }
      const startAttribute = ordered && start !== 1 ? ` start="${start}"` : '';
      return `<${tag} class="${listClass}"${startAttribute}>\n${items.map(item => this.listitem(item)).join('\n')}\n</${tag}>`;
    },
    listitem({ tokens, task, checked }) {
      for (const token of tokens) if (token.type === 'list') nestedLists.add(token);
      if (!task) return `<li>${this.parser.parse(tokens)}</li>`;
      const [label, ...rest] = tokens.filter(token => token.type !== 'checkbox');
      let inlineLabel = '';
      if (label) {
        inlineLabel =
          'tokens' in label && label.tokens ? this.parser.parseInline(label.tokens) : this.parser.parse([label]);
      }
      const stateClass = checked ? ' is-checked' : '';
      return `<li class="notes-task-item"><span class="notes-task-box${stateClass}" aria-hidden="true"></span><span class="notes-task-label">${inlineLabel}</span>${this.parser.parse(rest)}</li>`;
    },
    table(token) {
      return `<div class="notes-table-wrapper">${Renderer.prototype.table.call(this, token).trimEnd()}</div>`;
    },
    tablecell({ header, align, tokens }) {
      const tag = header ? 'th' : 'td';
      const alignment = align ? ` class="notes-align-${align}"` : '';
      return `<${tag}${alignment}>${this.parser.parseInline(tokens)}</${tag}>`;
    }
  }
});

/** Renders release notes for Angular's sanitized innerHTML binding. */
export function renderReleaseNotesMarkdown(rawMarkdown: string): string {
  return releaseMarkdown.parse(parseAppReleaseNotes(rawMarkdown).body, { async: false });
}
