import { Marked, type Tokens } from 'marked';

export interface RenderedMarkdown {
  html: string;
  codeBlocks: string[];
  localImages: string[];
}

export function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function isSafeExternalUrl(href: string): boolean {
  return /^https?:\/\//i.test(href) || /^mailto:/i.test(href);
}

function isDataImageUrl(src: string): boolean {
  return /^data:image\/[a-z0-9.+-]+;base64,/i.test(src);
}

const CJK_PUNCT_RE = /[，。：；！？（）【】《》「」、·“”‘’—]/g;

export function slugifyHeading(rawText: string): string {
  const stripped = rawText
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[`*~]/g, '')
    .trim();

  let out = '';
  let lastDash = false;
  for (const ch of stripped) {
    if (/\s/.test(ch) || ch === '-') {
      if (out.length > 0 && !lastDash) {
        out += '-';
        lastDash = true;
      }
    } else if (/^[a-zA-Z0-9_]$/.test(ch)) {
      out += ch.toLowerCase();
      lastDash = false;
    } else if (ch.charCodeAt(0) > 127 && !CJK_PUNCT_RE.test(ch)) {
      CJK_PUNCT_RE.lastIndex = 0;
      out += ch;
      lastDash = false;
    } else {
      CJK_PUNCT_RE.lastIndex = 0;
    }
  }
  return out.replace(/^-+|-+$/g, '') || 'section';
}

export function renderMarkdownSafe(markdownText: string): RenderedMarkdown {
  const codeBlocks: string[] = [];
  const localImages: string[] = [];
  const slugCounts = new Map<string, number>();
  const marked = new Marked({ gfm: true, breaks: false });

  marked.use({
    renderer: {
      html(token: Tokens.HTML | Tokens.Tag) {
        const text = token.text || '';
        const trimmed = text.trim();
        if (/^<!--[\s\S]*-->$/.test(trimmed)) return '';
        if (/^<br\s*\/?>$/i.test(trimmed)) return '<br />';
        if (/^<hr\s*\/?>$/i.test(trimmed)) return '<hr />';
        return `<span class="gp-md-raw-html">${escapeHtml(text)}</span>`;
      },

      code(token: Tokens.Code) {
        const idx = codeBlocks.length;
        codeBlocks.push(token.text);
        const lang = (token.lang || '').trim().split(/\s+/)[0] || 'text';
        return (
          `<div class="gp-md-code-card">` +
          `<div class="gp-md-code-header">` +
          `<span class="gp-md-code-lang">${escapeHtml(lang)}</span>` +
          `<button type="button" class="gp-md-code-copy" data-copy-idx="${idx}" title="复制代码">复制</button>` +
          `</div>` +
          `<pre class="gp-md-code-pre"><code>${escapeHtml(token.text)}</code></pre>` +
          `</div>`
        );
      },

      table(token: Tokens.Table) {
        let headerHtml = '<tr>';
        for (let i = 0; i < token.header.length; i += 1) {
          const cell = token.header[i];
          const align = token.align[i];
          const alignAttr = align ? ` style="text-align:${align}"` : '';
          headerHtml += `<th${alignAttr}>${this.parser.parseInline(cell.tokens)}</th>`;
        }
        headerHtml += '</tr>';

        let bodyHtml = '';
        for (const row of token.rows) {
          bodyHtml += '<tr>';
          for (let i = 0; i < row.length; i += 1) {
            const cell = row[i];
            const align = token.align[i];
            const alignAttr = align ? ` style="text-align:${align}"` : '';
            bodyHtml += `<td${alignAttr}>${this.parser.parseInline(cell.tokens)}</td>`;
          }
          bodyHtml += '</tr>';
        }
        return `<div class="gp-md-table-wrap"><table><thead>${headerHtml}</thead><tbody>${bodyHtml}</tbody></table></div>`;
      },

      link(token: Tokens.Link) {
        const href = (token.href || '').trim();
        const titleAttr = token.title ? ` title="${escapeHtml(token.title)}"` : '';
        const body = this.parser.parseInline(token.tokens);
        if (!href) return body;
        if (href.startsWith('#')) {
          return `<a href="${escapeHtml(href)}" class="gp-md-anchor-link"${titleAttr}>${body}</a>`;
        }
        if (isSafeExternalUrl(href)) {
          return `<a href="${escapeHtml(href)}" target="_blank" rel="noreferrer"${titleAttr}>${body}</a>`;
        }
        if (/^(javascript|vbscript|data):/i.test(href)) {
          return `<span class="gp-md-blocked-link">${body}</span>`;
        }
        return `<span class="gp-md-local-link">${body}</span>`;
      },

      image(token: Tokens.Image) {
        const src = (token.href || '').trim();
        const alt = escapeHtml((token.text || '').trim());
        if (!src) return '';
        if (isDataImageUrl(src)) {
          return `<img src="${escapeHtml(src)}" alt="${alt}" class="gp-md-img" />`;
        }
        if (/^https?:\/\//i.test(src)) {
          return `<span class="gp-pill">${alt || '外部图片'}</span>`;
        }
        if (/^(javascript|vbscript|data):/i.test(src)) return '';
        if (!localImages.includes(src)) localImages.push(src);
        return `<img data-local-img="${escapeHtml(src)}" alt="${alt}" class="gp-md-img is-loading" />`;
      },

      heading(token: Tokens.Heading) {
        const depth = token.depth;
        const body = this.parser.parseInline(token.tokens);
        const baseSlug = slugifyHeading(token.text || '');
        const count = (slugCounts.get(baseSlug) ?? 0) + 1;
        slugCounts.set(baseSlug, count);
        const slug = count === 1 ? baseSlug : `${baseSlug}-${count}`;
        return `<h${depth} id="${escapeHtml(slug)}">${body}</h${depth}>`;
      },
    },
  });

  const html = marked.parse(markdownText || '', { async: false }) as string;
  return { html, codeBlocks, localImages };
}
