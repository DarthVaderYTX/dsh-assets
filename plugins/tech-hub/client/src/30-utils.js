    function cx(...values) {
      return values.filter(Boolean).join(' ');
    }

    function uid(prefix) {
      const random = Math.random().toString(36).slice(2, 10);
      return `${prefix}-${Date.now().toString(36)}-${random}`;
    }

    /** Fill `{name}` placeholders in one pass so values containing braces are not re-expanded. */
    function formatMessage(template, variables) {
      if (!variables || typeof template !== 'string') return template;
      return template.replace(/\{(\w+)\}/g, (match, key) =>
        Object.prototype.hasOwnProperty.call(variables, key) ? String(variables[key]) : match,
      );
    }

    function makeTranslate(props, language = 'auto') {
      const forced = language === 'zh' ? ZH : language === 'en' ? EN : null;
      return (key, variables) => {
        let value;
        if (forced) value = forced[key] ?? EN[key] ?? ZH[key];
        if (!forced && (typeof value !== 'string' || value === key || value === '')) {
          if (typeof props.t === 'function') {
            try {
              value = props.t(key);
            } catch {
              value = undefined;
            }
          }
        }
        if (typeof value !== 'string' || value === key || value === '') {
          value = ZH[key] ?? EN[key] ?? key;
        }
        return formatMessage(value, variables);
      };
    }
