/**
 * CADVIS v2 — Application Router, Multi-Conference + Dual-Era Config & State Controller
 * Supports:
 * - Multi-conference live pipeline (2023–2026): All (4 Conf), CAADRIA, eCAADe, ACADIA, SIGraDi
 *   enriched via Crossref DOI 10.52842 + OpenAlex (abstracts, citations, institutions)
 * - Original CAADRIA historical archive (1996–2022 in ../Json/ & ../Csv/)
 */

import { initHomeView } from './home.js';
import { createDomainsController } from './domains.js';
import { createNetworkController } from './network.js';
import { createWordCloudController } from './wordcloud.js';
import { createTrendsController } from './trends.js';

export const PIPELINE_RANGE = { minYear: 2023, maxYear: 2026 };

export const CONFERENCES = [
  { id: 'all', label: 'All (4 Conf)', fullLabel: 'All 4 Conferences', region: 'Global' },
  { id: 'caadria', label: 'CAADRIA', fullLabel: 'CAADRIA', region: 'Asia-Pacific' },
  { id: 'ecaade', label: 'eCAADe', fullLabel: 'eCAADe', region: 'Europe' },
  { id: 'acadia', label: 'ACADIA', fullLabel: 'ACADIA', region: 'North America' },
  { id: 'sigradi', label: 'SIGraDi', fullLabel: 'SIGraDi', region: 'Latin America' },
];

export const VALID_CONFERENCES = new Set(CONFERENCES.map((c) => c.id));

export const NETWORK_CONFIG = {
  author: {
    label: 'Author Network',
    shortLabel: 'Co-Author',
    minYear: 1996,
    maxYear: 2026,
    archiveMaxYear: 2022,
    supportsArchive: true,
    jsonPath: (from, to, conf = 'all') => (
      from >= PIPELINE_RANGE.minYear
        ? `./data/conferences/${conf}/Json/Author/A${from}${to}.json`
        : `../Json/Author/A${from}${to}.json`
    ),
    externalUrl: (name) => `https://papers.cumincad.org/cgi-bin/works/Search?search=${encodeURIComponent(name)}`,
    externalLabel: 'Search Author on CumInCAD',
    pipelinePresets: [[2023, 2026], [2025, 2026], [2026, 2026]],
    cumulativePresets: [[1996, 2005], [1996, 2015], [1996, 2022]],
    slicePresets: [[2011, 2015], [2016, 2022]],
  },
  work: {
    label: 'Paper Network',
    shortLabel: 'Co-Paper',
    minYear: 1996,
    maxYear: 2026,
    archiveMaxYear: 2022,
    supportsArchive: true,
    jsonPath: (from, to, conf = 'all') => (
      from >= PIPELINE_RANGE.minYear
        ? `./data/conferences/${conf}/Json/Work/W${from}${to}.json`
        : `../Json/Work/W${from}${to}.json`
    ),
    externalUrl: (name) => `https://papers.cumincad.org/cgi-bin/works/paper/${encodeURIComponent(name)}`,
    externalLabel: 'Open Paper on CumInCAD',
    pipelinePresets: [[2023, 2026], [2025, 2026], [2026, 2026]],
    cumulativePresets: [[1996, 2005], [1996, 2015], [1996, 2022]],
    slicePresets: [[2011, 2015], [2016, 2022]],
  },
  keyword: {
    label: 'Keyword Network',
    shortLabel: 'Co-Keyword',
    minYear: 2008,
    maxYear: 2026,
    archiveMaxYear: 2022,
    supportsArchive: true,
    jsonPath: (from, to, conf = 'all') => (
      from >= PIPELINE_RANGE.minYear
        ? `./data/conferences/${conf}/Json/Keyword/K${from}${to}.json`
        : `../Json/Keyword/K${from}${to}.json`
    ),
    externalUrl: (name) => `https://papers.cumincad.org/cgi-bin/works/Search?search=${encodeURIComponent(name)}`,
    externalLabel: 'Search Keyword on CumInCAD',
    pipelinePresets: [[2023, 2026], [2025, 2026], [2026, 2026]],
    cumulativePresets: [[2008, 2017], [2008, 2022]],
    slicePresets: [[2013, 2017], [2018, 2022]],
  },
  citation: {
    label: 'Citation Network',
    shortLabel: 'Citations & Coupling',
    minYear: 2023,
    maxYear: 2026,
    archiveMaxYear: 2026,
    supportsArchive: false,
    jsonPath: (from, to, conf = 'all') => `./data/conferences/${conf}/Json/Citation/C${from}${to}.json`,
    externalUrl: (name) => `https://papers.cumincad.org/cgi-bin/works/paper/${encodeURIComponent(name)}`,
    externalLabel: 'Open Paper on CumInCAD',
    pipelinePresets: [[2023, 2026], [2023, 2024], [2025, 2026], [2024, 2024]],
    cumulativePresets: [],
    slicePresets: [],
  },
};

export const WORDCLOUD_CONFIG = {
  minYear: 2008,
  maxYear: 2026,
  archiveMaxYear: 2022,
  csvPath: (from, to, conf = 'all') => (
    from >= PIPELINE_RANGE.minYear
      ? `./data/conferences/${conf}/Csv/Keyword/KW${from}${to}.csv`
      : `../Csv/Keyword/KW${from}${to}.csv`
  ),
  pipelinePresets: [[2023, 2026], [2025, 2026], [2026, 2026]],
  cumulativePresets: [[2008, 2017], [2008, 2022]],
  slicePresets: [[2013, 2017], [2018, 2022]],
};

export const TRENDS_CONFIG = {
  betweenness: {
    label: 'Betweenness Centrality',
    shortLabel: 'Betweenness',
    csvPath: '../Csv/Bchart.csv',
    yAxisLabel: 'Betweenness Centrality',
    formatValue: (v) => (v === 0 ? '0' : v < 0.001 ? v.toExponential(2) : v.toFixed(4)),
  },
  publication: {
    label: 'Cumulative Publications',
    shortLabel: 'Publications',
    csvPath: '../Csv/Pchart.csv',
    yAxisLabel: 'Cumulative Papers',
    formatValue: (v) => Math.round(v).toLocaleString(),
  },
};

export function clampYearRange(from, to, minYear, maxYear, archiveMaxYear = 2022) {
  let f = Number.isFinite(Number(from)) ? Math.round(Number(from)) : PIPELINE_RANGE.minYear;
  let t = Number.isFinite(Number(to)) ? Math.round(Number(to)) : maxYear;
  f = Math.max(minYear, Math.min(maxYear, f));
  t = Math.max(minYear, Math.min(maxYear, t));

  if (f >= PIPELINE_RANGE.minYear) {
    t = Math.max(f, Math.min(PIPELINE_RANGE.maxYear, t));
  } else {
    t = Math.max(f, Math.min(archiveMaxYear, t));
  }
  return [f, t];
}

export function showToast(message, durationMs = 2600) {
  const container = document.getElementById('toast-container');
  if (!container) return;
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = message;
  container.appendChild(el);
  setTimeout(() => {
    el.style.opacity = '0';
    el.style.transition = 'opacity 200ms ease';
    setTimeout(() => el.remove(), 220);
  }, durationMs);
}

export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 500);
}

const VALID_VIEWS = new Set(['home', 'domains', 'network', 'wordcloud', 'trends']);

const appState = {
  view: 'home',
  domains: { conf: 'all' },
  network: { type: 'author', conf: 'all', from: 2023, to: 2026, focus: null },
  wordcloud: { conf: 'all', from: 2023, to: 2026 },
  trends: { metric: 'betweenness' },
};

function sanitizeConf(c, fallback = 'all') {
  return VALID_CONFERENCES.has(c) ? c : fallback;
}

function parseRouteFromUrl() {
  const params = new URLSearchParams(window.location.search);
  const hashView = window.location.hash.replace(/^#/, '').split('?')[0];
  let view = params.get('view') || (VALID_VIEWS.has(hashView) ? hashView : 'home');
  if (!VALID_VIEWS.has(view)) view = 'home';

  const result = { view };
  if (view === 'domains') {
    result.conf = sanitizeConf(params.get('conf'), appState.domains.conf);
  } else if (view === 'network') {
    const rawType = params.get('type');
    const type = NETWORK_CONFIG[rawType] ? rawType : appState.network.type;
    const cfg = NETWORK_CONFIG[type];
    const [from, to] = clampYearRange(
      params.get('from') ?? appState.network.from,
      params.get('to') ?? appState.network.to,
      cfg.minYear,
      cfg.maxYear,
      cfg.archiveMaxYear
    );
    result.type = type;
    result.conf = sanitizeConf(params.get('conf'), appState.network.conf);
    result.from = from;
    result.to = to;
    result.focus = params.get('focus') || null;
  } else if (view === 'wordcloud') {
    const [from, to] = clampYearRange(
      params.get('from') ?? appState.wordcloud.from,
      params.get('to') ?? appState.wordcloud.to,
      WORDCLOUD_CONFIG.minYear,
      WORDCLOUD_CONFIG.maxYear,
      WORDCLOUD_CONFIG.archiveMaxYear
    );
    result.conf = sanitizeConf(params.get('conf'), appState.wordcloud.conf);
    result.from = from;
    result.to = to;
  } else if (view === 'trends') {
    const m = params.get('metric');
    result.metric = m === 'publication' || m === 'betweenness' ? m : appState.trends.metric;
  }
  return result;
}

function buildUrlForState(next) {
  const params = new URLSearchParams();
  if (next.view !== 'home') {
    params.set('view', next.view);
    if (next.view === 'domains') {
      params.set('conf', appState.domains.conf);
    } else if (next.view === 'network') {
      params.set('type', appState.network.type);
      if (appState.network.from >= PIPELINE_RANGE.minYear) {
        params.set('conf', appState.network.conf);
      }
      params.set('from', String(appState.network.from));
      params.set('to', String(appState.network.to));
      if (appState.network.focus) params.set('focus', appState.network.focus);
    } else if (next.view === 'wordcloud') {
      if (appState.wordcloud.from >= PIPELINE_RANGE.minYear) {
        params.set('conf', appState.wordcloud.conf);
      }
      params.set('from', String(appState.wordcloud.from));
      params.set('to', String(appState.wordcloud.to));
    } else if (next.view === 'trends') {
      params.set('metric', appState.trends.metric);
    }
  }
  const qs = params.toString();
  return qs ? `?${qs}` : window.location.pathname;
}

function updateDocumentTitle() {
  if (appState.view === 'home') {
    document.title = 'CADVIS — Multi-Conference CAD Academic Network Analysis (1996–2026)';
  } else if (appState.view === 'domains') {
    const cLabel = CONFERENCES.find((c) => c.id === appState.domains.conf)?.fullLabel || 'All';
    document.title = `Domain Analysis (${cLabel} 2023–2026) · CADVIS`;
  } else if (appState.view === 'network') {
    const cfg = NETWORK_CONFIG[appState.network.type];
    document.title = `${appState.network.from}–${appState.network.to} ${cfg.label} · CADVIS`;
  } else if (appState.view === 'wordcloud') {
    document.title = `${appState.wordcloud.from}–${appState.wordcloud.to} Keyword Cloud · CADVIS`;
  } else if (appState.view === 'trends') {
    const label = appState.trends.metric === 'publication' ? 'Publication Trends' : 'Betweenness Trends';
    document.title = `${label} · CADVIS`;
  }
}

document.addEventListener('DOMContentLoaded', () => {
  const panels = {
    home: document.getElementById('view-home'),
    domains: document.getElementById('view-domains'),
    network: document.getElementById('view-network'),
    wordcloud: document.getElementById('view-wordcloud'),
    trends: document.getElementById('view-trends'),
  };

  let domainsCtrl = null;
  let networkCtrl = null;
  let wordcloudCtrl = null;
  let trendsCtrl = null;

  function navigate(next, { replace = false } = {}) {
    const view = VALID_VIEWS.has(next.view) ? next.view : 'home';
    appState.view = view;

    if (view === 'domains') {
      appState.domains = { conf: sanitizeConf(next.conf, appState.domains.conf) };
    } else if (view === 'network') {
      const type = NETWORK_CONFIG[next.type] ? next.type : appState.network.type;
      const cfg = NETWORK_CONFIG[type];
      const [from, to] = clampYearRange(
        next.from ?? appState.network.from,
        next.to ?? appState.network.to,
        cfg.minYear,
        cfg.maxYear,
        cfg.archiveMaxYear
      );
      const conf = sanitizeConf(next.conf, appState.network.conf);
      appState.network = { type, conf, from, to, focus: next.focus || null };
    } else if (view === 'wordcloud') {
      const [from, to] = clampYearRange(
        next.from ?? appState.wordcloud.from,
        next.to ?? appState.wordcloud.to,
        WORDCLOUD_CONFIG.minYear,
        WORDCLOUD_CONFIG.maxYear,
        WORDCLOUD_CONFIG.archiveMaxYear
      );
      const conf = sanitizeConf(next.conf, appState.wordcloud.conf);
      appState.wordcloud = { conf, from, to };
    } else if (view === 'trends') {
      const metric = next.metric === 'publication' || next.metric === 'betweenness'
        ? next.metric
        : appState.trends.metric;
      appState.trends = { metric };
    }

    const url = buildUrlForState(appState);
    if (replace) {
      window.history.replaceState(null, '', url);
    } else {
      window.history.pushState(null, '', url);
    }

    Object.entries(panels).forEach(([key, panel]) => {
      panel.hidden = key !== view;
    });

    document.querySelectorAll('.nav-tab').forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.view === view);
    });

    if (view !== 'network' && networkCtrl) {
      networkCtrl.onDeactivate();
    }

    if (view === 'domains') {
      if (!domainsCtrl) {
        domainsCtrl = createDomainsController(panels.domains, {
          onRouteChange: (update) => navigate({ view: 'domains', ...update }, { replace: true }),
          onOpenAuthorInNetwork: (authorName, conf, fromY, toY) => {
            navigate({ view: 'network', type: 'author', conf, from: fromY, to: toY, focus: authorName });
          },
          onOpenCitationNetwork: (conf, fromY, toY) => {
            navigate({ view: 'network', type: 'citation', conf, from: fromY, to: toY });
          },
        });
      }
      domainsCtrl.activate(appState.domains);
    } else if (view === 'network') {
      if (!networkCtrl) {
        networkCtrl = createNetworkController(panels.network, (update) => {
          navigate({ view: 'network', ...update }, { replace: true });
        });
      }
      networkCtrl.activate(appState.network);
    } else if (view === 'wordcloud') {
      if (!wordcloudCtrl) {
        wordcloudCtrl = createWordCloudController(panels.wordcloud, (update) => {
          navigate({ view: 'wordcloud', ...update }, { replace: true });
        });
      }
      wordcloudCtrl.activate(appState.wordcloud);
    } else if (view === 'trends') {
      if (!trendsCtrl) {
        trendsCtrl = createTrendsController(panels.trends, (update) => {
          navigate({ view: 'trends', ...update }, { replace: true });
        });
      }
      trendsCtrl.activate(appState.trends);
    }

    updateDocumentTitle();
  }

  initHomeView(panels.home, navigate);

  document.getElementById('brand-link').addEventListener('click', (e) => {
    e.preventDefault();
    navigate({ view: 'home' });
  });

  document.querySelectorAll('.nav-tab').forEach((btn) => {
    btn.addEventListener('click', () => {
      navigate({ view: btn.dataset.view });
    });
  });

  window.addEventListener('popstate', () => {
    navigate(parseRouteFromUrl(), { replace: true });
  });

  navigate(parseRouteFromUrl(), { replace: true });
});
