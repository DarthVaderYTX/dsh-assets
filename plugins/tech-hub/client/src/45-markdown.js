    function safeMarkdownHref(value) {
      const href = String(value || '').trim();
      // Protocol-relative URLs (`//host`) would leave the app origin; reject them too.
      if (/^\/\/|^\/\\/.test(href)) return null;
      return /^(https?:\/\/|mailto:|#|\/|\.{0,2}\/)/i.test(href) ? href : null;
    }

    function renderInlineMarkdown(text, prefix = 'md') {
      const source = String(text ?? '');
      const nodes = [];
      // `_`/`__` emphasis only counts at word boundaries, so snake_case identifiers
      // like TECHHUB_STAGE_VALUES or run_id are not italicized.
      const pattern = /(`([^`]+)`|\*\*([^*]+)\*\*|(?<![A-Za-z0-9])__([^_]+)__(?![A-Za-z0-9])|\*([^*\n]+)\*|(?<![A-Za-z0-9])_([^_\n]+)_(?![A-Za-z0-9])|\[([^\]]+)\]\(([^)]+)\))/g;
      let cursor = 0;
      let key = 0;
      let match;
      while ((match = pattern.exec(source))) {
        if (match.index > cursor) nodes.push(source.slice(cursor, match.index));
        if (match[2] !== undefined) {
          nodes.push(h('code', { key: `${prefix}-code-${key}` }, match[2]));
        } else if (match[3] !== undefined || match[4] !== undefined) {
          const inner = match[3] !== undefined ? match[3] : match[4];
          nodes.push(h('strong', { key: `${prefix}-strong-${key}` }, ...renderInlineMarkdown(inner, `${prefix}-strong-${key}`)));
        } else if (match[5] !== undefined || match[6] !== undefined) {
          const inner = match[5] !== undefined ? match[5] : match[6];
          nodes.push(h('em', { key: `${prefix}-em-${key}` }, ...renderInlineMarkdown(inner, `${prefix}-em-${key}`)));
        } else {
          const label = match[7];
          const href = safeMarkdownHref(match[8]);
          if (href) {
            nodes.push(
              h(
                'a',
                { key: `${prefix}-link-${key}`, href, target: '_blank', rel: 'noreferrer' },
                ...renderInlineMarkdown(label, `${prefix}-link-${key}`),
              ),
            );
          } else {
            nodes.push(...renderInlineMarkdown(label, `${prefix}-label-${key}`));
          }
        }
        cursor = pattern.lastIndex;
        key += 1;
      }
      if (cursor < source.length) nodes.push(source.slice(cursor));
      return nodes;
    }

    function markdownTableCells(line) {
      return line
        .trim()
        .replace(/^\|/, '')
        .replace(/\|$/, '')
        .split('|')
        .map((cell) => cell.trim());
    }

    function isMarkdownTableSeparator(line) {
      // A single-column table still uses pipes (`| --- |`), so a bare `---` stays a rule.
      if (!String(line).includes('|')) return false;
      return /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(line);
    }

    function isMarkdownBlockStart(line) {
      return /^\s*(#{1,6}\s|```|>\s?|[-*+]\s|\d+\.\s|---+\s*$|\*\*\*+\s*$|___+\s*$)/.test(line);
    }

    function renderMarkdownBlocks(markdown, prefix = 'md') {
      const lines = String(markdown || '').replace(/\r\n?/g, '\n').split('\n');
      const nodes = [];
      let index = 0;
      let key = 0;
      while (index < lines.length) {
        const line = lines[index];
        if (line.trim() === '') {
          index += 1;
          continue;
        }
        const fence = /^\s*```([A-Za-z0-9_-]*)\s*$/.exec(line);
        if (fence) {
          const language = fence[1];
          const code = [];
          index += 1;
          while (index < lines.length && !/^\s*```\s*$/.test(lines[index])) {
            code.push(lines[index]);
            index += 1;
          }
          if (index < lines.length) index += 1;
          nodes.push(
            h(
              'pre',
              { key: `${prefix}-codeblock-${key}` },
              h('code', { className: language ? `language-${language}` : undefined }, code.join('\n')),
            ),
          );
          key += 1;
          continue;
        }
        const heading = /^(#{1,6})\s+(.*)$/.exec(line);
        if (heading) {
          const level = heading[1].length;
          nodes.push(
            h(
              `h${level}`,
              { key: `${prefix}-heading-${key}` },
              ...renderInlineMarkdown(heading[2], `${prefix}-heading-${key}`),
            ),
          );
          key += 1;
          index += 1;
          continue;
        }
        if (/^\s*(?:---+|\*\*\*+|___+)\s*$/.test(line)) {
          nodes.push(h('hr', { key: `${prefix}-hr-${key}` }));
          key += 1;
          index += 1;
          continue;
        }
        if (/^\s*>\s?/.test(line)) {
          const quote = [];
          while (index < lines.length && /^\s*>\s?/.test(lines[index])) {
            quote.push(lines[index].replace(/^\s*>\s?/, ''));
            index += 1;
          }
          nodes.push(
            h('blockquote', { key: `${prefix}-quote-${key}` }, ...renderMarkdownBlocks(quote.join('\n'), `${prefix}-quote-${key}`)),
          );
          key += 1;
          continue;
        }
        if (/^\s*[-*+]\s+/.test(line) || /^\s*\d+\.\s+/.test(line)) {
          const ordered = /^\s*\d+\.\s+/.test(line);
          const items = [];
          const itemPattern = ordered ? /^\s*\d+\.\s+(.*)$/ : /^\s*[-*+]\s+(.*)$/;
          while (index < lines.length) {
            const item = itemPattern.exec(lines[index]);
            if (!item) break;
            items.push(item[1]);
            index += 1;
          }
          nodes.push(
            h(
              ordered ? 'ol' : 'ul',
              { key: `${prefix}-list-${key}` },
              items.map((item, itemIndex) =>
                h('li', { key: `${prefix}-item-${key}-${itemIndex}` }, ...renderInlineMarkdown(item, `${prefix}-item-${key}-${itemIndex}`)),
              ),
            ),
          );
          key += 1;
          continue;
        }
        if (line.includes('|') && index + 1 < lines.length && isMarkdownTableSeparator(lines[index + 1])) {
          const header = markdownTableCells(line);
          const rows = [];
          index += 2;
          while (index < lines.length && lines[index].includes('|') && lines[index].trim() !== '') {
            rows.push(markdownTableCells(lines[index]));
            index += 1;
          }
          nodes.push(
            h(
              'table',
              { key: `${prefix}-table-${key}` },
              h(
                'thead',
                null,
                h(
                  'tr',
                  null,
                  header.map((cell, cellIndex) =>
                    h(
                      'th',
                      { key: `${prefix}-th-${key}-${cellIndex}` },
                      ...renderInlineMarkdown(cell, `${prefix}-th-${key}-${cellIndex}`),
                    ),
                  ),
                ),
              ),
              h(
                'tbody',
                null,
                rows.map((row, rowIndex) =>
                  h(
                    'tr',
                    { key: `${prefix}-tr-${key}-${rowIndex}` },
                    header.map((_, cellIndex) =>
                      h(
                        'td',
                        { key: `${prefix}-td-${key}-${rowIndex}-${cellIndex}` },
                        ...renderInlineMarkdown(row[cellIndex] || '', `${prefix}-td-${key}-${rowIndex}-${cellIndex}`),
                      ),
                    ),
                  ),
                ),
              ),
            ),
          );
          key += 1;
          continue;
        }
        const paragraph = [line.trim()];
        index += 1;
        while (index < lines.length && lines[index].trim() !== '' && !isMarkdownBlockStart(lines[index])) {
          paragraph.push(lines[index].trim());
          index += 1;
        }
        // Wrapped lines inside one paragraph: keep a space between Latin words, but
        // do not inject spaces into wrapped Chinese text.
        const cjk = /[\u3000-\u9fff\uff00-\uffef]/;
        let paragraphText = paragraph[0] || '';
        for (let part = 1; part < paragraph.length; part += 1) {
          const next = paragraph[part];
          const glue = cjk.test(paragraphText.slice(-1)) || cjk.test(next.charAt(0)) ? '' : ' ';
          paragraphText += glue + next;
        }
        nodes.push(
          h('p', { key: `${prefix}-paragraph-${key}` }, ...renderInlineMarkdown(paragraphText, `${prefix}-paragraph-${key}`)),
        );
        key += 1;
      }
      return nodes;
    }

    function MarkdownView({ markdown }) {
      return h('div', { className: 'th-markdown' }, ...renderMarkdownBlocks(markdown));
    }
