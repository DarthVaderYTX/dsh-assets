window.__ModuleLoader__.load({
  id: 'tech-hub',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const {
      useCallback,
      useEffect,
      useMemo,
      useRef,
      useState,
    } = React;

    const NS = 'techhub';
    const API_BASE = '/techhub/api';
    const TAB_KEY = 'techhub:active-tab';
