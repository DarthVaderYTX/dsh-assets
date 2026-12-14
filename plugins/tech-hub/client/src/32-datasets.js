    function parseCsv(raw, limit, t) {
      const rows = [];
      let row = [];
      let field = '';
      let inQuotes = false;
      for (let index = 0; index < raw.length; index += 1) {
        const character = raw[index];
        if (inQuotes) {
          if (character === '"') {
            if (raw[index + 1] === '"') {
              field += '"';
              index += 1;
            } else {
              inQuotes = false;
            }
          } else {
            field += character;
          }
          continue;
        }
        if (character === '"') {
          inQuotes = true;
        } else if (character === ',') {
          row.push(field);
          field = '';
        } else if (character === '\n') {
          row.push(field);
          rows.push(row);
          row = [];
          field = '';
        } else if (character === '\r') {
          if (raw[index + 1] === '\n') index += 1;
          row.push(field);
          rows.push(row);
          row = [];
          field = '';
        } else {
          field += character;
        }
      }
      if (field !== '' || row.length > 0) {
        row.push(field);
        rows.push(row);
      }
      const cleanRows = rows.filter((candidate) => !(candidate.length === 1 && candidate[0].trim() === ''));
      if (cleanRows.length === 0) throw new Error(t ? t('datasets.parseCsvEmpty') : 'CSV 内容为空');
      // Keep duplicate header names distinct so later columns do not overwrite earlier values.
      const seenHeaders = new Map();
      const columns = cleanRows[0].map((value, index) => {
        const base = value.trim() || `Column ${index + 1}`;
        const count = (seenHeaders.get(base) || 0) + 1;
        seenHeaders.set(base, count);
        return count === 1 ? base : `${base}_${count}`;
      });
      const dataRows = cleanRows.slice(1);
      const previewRows = [];
      for (let index = 0; index < dataRows.length && index < limit; index += 1) {
        const values = dataRows[index];
        const record = {};
        for (let column = 0; column < columns.length; column += 1) record[columns[column]] = values[column] ?? '';
        previewRows.push(record);
      }
      return { columns, rows: previewRows, rowCount: dataRows.length };
    }

    function parseJsonl(raw, limit, t) {
      const lines = raw.split(/\r?\n/);
      const columns = [];
      const columnSet = new Set();
      const rows = [];
      let rowCount = 0;
      for (let index = 0; index < lines.length; index += 1) {
        const line = lines[index];
        if (line.trim() === '') continue;
        let value;
        try {
          value = JSON.parse(line);
        } catch (error) {
          throw new Error(
            t
              ? t('datasets.parseJsonlInvalid', { line: index + 1, message: error.message })
              : `第 ${index + 1} 行不是有效 JSON：${error.message}`,
          );
        }
        if (typeof value !== 'object' || value === null || Array.isArray(value)) {
          throw new Error(
            t ? t('datasets.parseJsonlObject', { line: index + 1 }) : `第 ${index + 1} 行必须是 JSON 对象`,
          );
        }
        rowCount += 1;
        for (const key of Object.keys(value)) {
          if (!columnSet.has(key)) {
            columnSet.add(key);
            columns.push(key);
          }
        }
        if (rows.length < limit) rows.push(value);
      }
      return { columns, rows, rowCount };
    }

    function parseDatasetText(raw, format, limit = 2000, t) {
      if (typeof raw !== 'string' || raw.trim() === '') {
        return { columns: [], rows: [], rowCount: 0, error: null };
      }
      const normalized = raw.charCodeAt(0) === 0xfeff ? raw.slice(1) : raw;
      try {
        const parsed = format === 'csv' ? parseCsv(normalized, limit, t) : parseJsonl(normalized, limit, t);
        return { ...parsed, error: null };
      } catch (error) {
        return {
          columns: [],
          rows: [],
          rowCount: 0,
          error: error instanceof Error ? error.message : String(error),
        };
      }
    }

    function detectDatasetFormat(raw, sourceName, fallback = 'jsonl') {
      const text = typeof raw === 'string' ? (raw.charCodeAt(0) === 0xfeff ? raw.slice(1) : raw).trim() : '';
      const lower = typeof sourceName === 'string' ? sourceName.toLowerCase() : '';
      if (text === '') {
        if (lower.endsWith('.csv')) return 'csv';
        if (lower.endsWith('.jsonl')) return 'jsonl';
        return fallback;
      }
      // Content wins: JSON-object lines identify JSONL regardless of the file name.
      if (text.startsWith('{')) return 'jsonl';
      const firstLine = text.split(/\r?\n/).find((line) => line.trim() !== '');
      if (firstLine) {
        try {
          const value = JSON.parse(firstLine);
          if (value !== null && typeof value === 'object' && !Array.isArray(value)) return 'jsonl';
        } catch {
          // Not a JSON object line; check whether the content is CSV.
        }
      }
      const looksLikeCsv = /[,\r\n]/.test(text) || lower.endsWith('.csv');
      if (looksLikeCsv) {
        const asCsv = parseDatasetText(text, 'csv', 1);
        if (asCsv.error === null) return 'csv';
      }
      if (lower.endsWith('.jsonl')) return 'jsonl';
      const asCsv = parseDatasetText(text, 'csv', 1);
      if (asCsv.error === null && asCsv.rowCount > 0) return 'csv';
      const asJsonl = parseDatasetText(text, 'jsonl', 1);
      if (asJsonl.error === null && asJsonl.rowCount > 0) return 'jsonl';
      return fallback;
    }

    function safeFilename(value, fallback = 'techhub') {
      const cleaned = String(value || '')
        .replace(/[\\/:*?"<>|]+/g, '-')
        .replace(/\s+/g, '_')
        .trim()
        .slice(0, 80);
      return cleaned || fallback;
    }

    function fileToBase64(file) {
      return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          const result = String(reader.result || '');
          const comma = result.indexOf(',');
          resolve(comma >= 0 ? result.slice(comma + 1) : result);
        };
        reader.onerror = () => reject(reader.error || new Error('Failed to read the file.'));
        reader.readAsDataURL(file);
      });
    }
