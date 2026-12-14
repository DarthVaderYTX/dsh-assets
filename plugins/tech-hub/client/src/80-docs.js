    function DocsPage({ t, pushToast }) {
      const [text, setText] = useState('');
      const [savedText, setSavedText] = useState('');
      const [phase, setPhase] = useState('loading');
      const [error, setError] = useState('');
      const [saving, setSaving] = useState(false);
      const [editing, setEditing] = useState(false);
      const dirty = text !== savedText;
      const tRef = useRef(t);
      tRef.current = t;

      // Load the guide once per mount. Depending on `t` would reload the page on
      // every UI language switch and silently throw away unsaved edits.
      useEffect(() => {
        let cancelled = false;
        const load = async () => {
          try {
            const response = await fetch(`${API_BASE}/guide`, { cache: 'no-store', credentials: 'same-origin' });
            if (!response.ok) {
              const payload = await response.json().catch(() => null);
              throw new Error(payload?.error?.message || `HTTP ${response.status}`);
            }
            const markdown = await response.text();
            if (cancelled) return;
            setText(markdown);
            setSavedText(markdown);
            setPhase('ready');
            setError('');
          } catch (caught) {
            if (cancelled) return;
            setError(tRef.current('docs.loadFailed', { message: caught instanceof Error ? caught.message : String(caught) }));
            setPhase('error');
          }
        };
        void load();
        return () => {
          cancelled = true;
        };
      }, []);

      const save = async () => {
        if (saving || phase !== 'ready') return;
        setSaving(true);
        setError('');
        try {
          const response = await fetch(`${API_BASE}/guide`, {
            method: 'PUT',
            headers: { 'content-type': 'application/json' },
            credentials: 'same-origin',
            body: JSON.stringify({ markdown: text }),
          });
          const payload = await response.json().catch(() => null);
          if (!response.ok) throw new Error(payload?.error?.message || `HTTP ${response.status}`);
          setSavedText(text);
          setEditing(false);
          pushToast(t('docs.saved'), 'success');
        } catch (caught) {
          setError(t('docs.saveFailed', { message: caught instanceof Error ? caught.message : String(caught) }));
        } finally {
          setSaving(false);
        }
      };

      return h(
        'div',
        { className: 'th-page th-docs-page' },
        h(
          'div',
          { className: 'th-pagehead' },
          h(
            'div',
            { className: 'th-pagehead-copy' },
            h('span', { className: 'th-kicker' }, t('docs.kicker')),
            h('h1', null, t('docs.title')),
            h('p', null, t('docs.subtitle')),
          ),
          h(
            'div',
            { className: 'th-docs-actions' },
            editing
              ? [
                  h(
                    Button,
                    {
                      key: 'cancel',
                      variant: 'ghost',
                      onClick: () => {
                        setText(savedText);
                        setEditing(false);
                        setError('');
                      },
                      disabled: saving,
                    },
                    t('common.cancel'),
                  ),
                  h(
                    Button,
                    {
                      key: 'save',
                      variant: 'primary',
                      icon: 'save',
                      onClick: save,
                      disabled: saving || phase !== 'ready',
                    },
                    saving ? t('docs.saving') : t('docs.save'),
                  ),
                ]
              : h(
                  Button,
                  {
                    variant: 'primary',
                    icon: 'edit',
                    onClick: () => setEditing(true),
                    disabled: phase !== 'ready',
                  },
                  t('docs.edit'),
                ),
          ),
        ),
        h(
          'div',
          { className: 'th-docs-toolbar' },
          h('span', null, t('docs.characters', { n: text.length })),
          h(
            'span',
            { className: cx('th-docs-state', editing && dirty && 'is-dirty') },
            editing ? (dirty ? t('docs.unsaved') : t('docs.savedHint')) : t('docs.readonly'),
          ),
          h('span', { className: 'th-docs-hint' }, editing ? t('docs.editHint') : t('docs.readonlyHint')),
        ),
        error ? h('div', { className: 'th-form-error', role: 'alert' }, h(Icon, { name: 'alert', size: 16 }), h('span', null, error)) : null,
        phase === 'loading'
          ? h('div', { className: 'th-docs-loading' }, h(Spinner, { label: t('docs.loading') }))
          : phase === 'error'
            ? null
            : editing
            ? h('textarea', {
                className: 'th-docs-editor',
                value: text,
                spellCheck: false,
                placeholder: t('docs.placeholder'),
                'aria-label': t('docs.editorLabel'),
                onChange: (event) => setText(event.target.value),
                onKeyDown: (event) => {
                  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
                    event.preventDefault();
                    void save();
                  }
                },
              })
            : h(
                'div',
                { className: 'th-docs-readonly', 'aria-label': t('docs.editorLabel') },
                text ? h(MarkdownView, { markdown: text }) : t('docs.placeholder'),
              ),
      );
    }
