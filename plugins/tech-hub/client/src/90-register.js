    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, { zh: ZH, en: EN }), 'techhub: dictionaries');
        const t = ctx.locale.bind(NS);
        ctx.slots.inject('main', () =>
          ctx.slots.register(
            {
              name: 'main',
              key: 'techhub',
              locale: NS,
              inject: () => ({ fallbackTranslate: t }),
            },
            TechHubPage,
          ),
        );
        ctx.slots.inject('sidebar.panellist', () =>
          ctx.slots.register(
            {
              name: 'sidebar.panellist',
              id: 'techhub',
              order: 20,
              locale: NS,
              label: () => t('panel'),
            },
            TechHubNavIcon,
          ),
        );
      },
    };
  },
});
