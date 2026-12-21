/**
 * CADVIS — Keyword Word Cloud Module (D3 v7 + d3.layout.cloud)
 * Reads ../Csv/Keyword/KW{from}{to}.csv (2008–2022) without Observable bloat.
 */

import { WORDCLOUD_CONFIG, CONFERENCES, PIPELINE_RANGE, showToast, downloadBlob } from './main.js';

const DEFAULT_STOPWORDS = ['the', 'and', 'to', 'of', 'from', 'on', 'as', 'in', 'for', 'with', 'a', 'an'];
const CLOUD_PALETTE = [
  '#0f766e', '#115e59', '#c2410c', '#1d4ed8', '#334155',
  '#b45309', '#0369a1', '#047857', '#7c2d12', '#475569',
];

function cleanKeyword(raw) {
  return String(raw || '')
    .trim()
    .replace(/^[“‘"\-—()\[\]{}]+/g, '')
    .replace(/[;:.!?()\[\]{},"'’”\-—]+$/g, '')
    .replace(/['’]s$/g, '')
    .substring(0, 60)
    .trim();
}

function escapeHtml(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function createWordCloudController(container, onRouteChange) {
  const cache = new Map();
  let loadSeq = 0;

  let currentConf = 'all';
  let currentFrom = 2023;
  let currentTo = 2026;
  let rawTerms = [];
  let maxWords = 85;
  let fontScale = 1.0;
  let rotationMode = 'horizontal'; // horizontal | mixed
  let caseInsensitive = true;
  let customStopwords = new Set(DEFAULT_STOPWORDS);
  let activeLayout = null;
  let lastRenderedWords = [];
  let lastLoadedKey = '';

  container.innerHTML = `
    <div class="workspace-toolbar" id="wc-toolbar">
      <div class="toolbar-group">
        <button type="button" class="btn btn-sm mobile-sidebar-btn" id="wc-sidebar-toggle">Settings</button>
        <select class="field-select" id="wc-conf" aria-label="Conference filter">
          ${CONFERENCES.map((c) => `<option value="${c.id}">${c.label}</option>`).join('')}
        </select>
        <span class="toolbar-label">Period</span>
        <select class="field-select" id="wc-year-from" aria-label="Word cloud start year"></select>
        <span style="color: var(--ink-muted);">–</span>
        <select class="field-select" id="wc-year-to" aria-label="Word cloud end year"></select>
      </div>
      <div class="toolbar-group">
        <div class="preset-chips" id="wc-presets"></div>
      </div>
    </div>

    <div class="workspace-body">
      <aside class="workspace-sidebar" id="wc-sidebar" aria-label="Word cloud settings">
        <div class="panel-card">
          <div class="panel-title"><span>Cloud Appearance</span></div>

          <div class="control-row">
            <div class="control-header">
              <span>Max Keywords</span>
              <span class="control-val" id="wc-max-val">85</span>
            </div>
            <input type="range" id="wc-max-words" min="20" max="150" step="5" value="85">
          </div>

          <div class="control-row">
            <div class="control-header">
              <span>Font Scale</span>
              <span class="control-val" id="wc-scale-val">1.0x</span>
            </div>
            <input type="range" id="wc-font-scale" min="0.6" max="1.6" step="0.1" value="1.0">
          </div>

          <div class="control-row">
            <label class="control-header" for="wc-rotation">Word Orientation</label>
            <select class="field-select" id="wc-rotation">
              <option value="horizontal" selected>Horizontal (Most legible)</option>
              <option value="mixed">Mixed (0° / 90°)</option>
            </select>
          </div>

          <div class="control-row" style="margin-top: 6px;">
            <label class="checkbox-row">
              <input type="checkbox" id="wc-case-merge" checked>
              <span>Merge case variants (e.g. BIM / Bim)</span>
            </label>
          </div>
        </div>

        <details class="collapsible-details">
          <summary>Stopwords Filter</summary>
          <div class="collapsible-content">
            <p style="font-size: 12px; color: var(--ink-muted); margin: 0 0 8px;">
              Comma-separated terms to exclude from the cloud and frequency table.
            </p>
            <textarea class="field-textarea" id="wc-stopwords" rows="4">${DEFAULT_STOPWORDS.join(', ')}</textarea>
            <button type="button" class="btn btn-sm" id="wc-apply-stopwords" style="margin-top: 8px; width: 100%;">
              Apply Stopwords
            </button>
          </div>
        </details>

        <div class="panel-card">
          <div class="panel-title"><span>Export</span></div>
          <button type="button" class="btn btn-sm" id="wc-export-svg" style="width: 100%;">
            Download Word Cloud SVG
          </button>
        </div>
      </aside>

      <div class="wc-stage" id="wc-stage" style="position: relative;">
        <div class="wc-canvas-card">
          <div class="card-header">
            <h2 id="wc-title">Keyword Word Cloud</h2>
            <span class="card-header-sub" id="wc-summary">Loading...</span>
          </div>
          <div class="wc-svg-wrap" id="wc-svg-wrap">
            <div class="graph-tooltip" id="wc-tooltip" hidden></div>
          </div>
        </div>

        <div class="wc-table-card">
          <div class="card-header">
            <h2>Top Keywords</h2>
            <span class="card-header-sub" id="wc-table-sub">Click term to search CumInCAD</span>
          </div>
          <div class="freq-list" id="wc-freq-list"></div>
        </div>

        <div class="loading-overlay" id="wc-loading" hidden>
          <div class="spinner"></div>
          <span>Building keyword cloud...</span>
        </div>
      </div>
    </div>
  `;

  const els = {
    sidebar: container.querySelector('#wc-sidebar'),
    sidebarToggle: container.querySelector('#wc-sidebar-toggle'),
    conf: container.querySelector('#wc-conf'),
    yearFrom: container.querySelector('#wc-year-from'),
    yearTo: container.querySelector('#wc-year-to'),
    presets: container.querySelector('#wc-presets'),
    maxWords: container.querySelector('#wc-max-words'),
    maxVal: container.querySelector('#wc-max-val'),
    fontScale: container.querySelector('#wc-font-scale'),
    scaleVal: container.querySelector('#wc-scale-val'),
    rotation: container.querySelector('#wc-rotation'),
    caseMerge: container.querySelector('#wc-case-merge'),
    stopwords: container.querySelector('#wc-stopwords'),
    applyStopwords: container.querySelector('#wc-apply-stopwords'),
    exportSvg: container.querySelector('#wc-export-svg'),
    title: container.querySelector('#wc-title'),
    summary: container.querySelector('#wc-summary'),
    svgWrap: container.querySelector('#wc-svg-wrap'),
    tooltip: container.querySelector('#wc-tooltip'),
    freqList: container.querySelector('#wc-freq-list'),
    loading: container.querySelector('#wc-loading'),
  };

  function populateYearControls() {
    const { minYear, maxYear, archiveMaxYear, pipelinePresets, cumulativePresets, slicePresets } = WORDCLOUD_CONFIG;
    const isLive = currentFrom >= PIPELINE_RANGE.minYear;
    els.conf.value = currentConf;
    els.conf.disabled = !isLive;
    els.conf.title = isLive ? 'Select conference (2023–2026 Live Pipeline)' : '1996–2022 archive contains CAADRIA only';

    els.yearFrom.innerHTML = '';
    els.yearTo.innerHTML = '';

    for (let y = minYear; y <= maxYear; y++) {
      const optF = document.createElement('option');
      optF.value = String(y);
      optF.textContent = y >= 2023 ? `${y} (Live)` : String(y);
      if (y === currentFrom) optF.selected = true;
      els.yearFrom.appendChild(optF);
    }

    const toUpper = isLive ? maxYear : archiveMaxYear;
    for (let y = currentFrom; y <= toUpper; y++) {
      const optT = document.createElement('option');
      optT.value = String(y);
      optT.textContent = String(y);
      if (y === currentTo) optT.selected = true;
      els.yearTo.appendChild(optT);
    }

    els.presets.innerHTML = '';
    const addPreset = ([a, b], isSlice, badge) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `chip${isSlice ? ' is-slice' : ''}${a === currentFrom && b === currentTo ? ' is-active' : ''}`;
      btn.textContent = badge ? `${a === b ? a : `${a}–${b}`} · ${badge}` : (a === b ? String(a) : `${a}–${b}`);
      btn.addEventListener('click', () => onRouteChange({ conf: currentConf, from: a, to: b }));
      els.presets.appendChild(btn);
    };

    (pipelinePresets || []).forEach((p, idx) => addPreset(p, true, idx === 0 ? 'Live' : ''));
    cumulativePresets.forEach((p) => addPreset(p, false, ''));
    slicePresets.forEach((p) => {
      if (cumulativePresets.some((c) => c[0] === p[0] && c[1] === p[1])) return;
      addPreset(p, false, '');
    });
  }

  function computeFrequencies() {
    const counts = new Map();
    const displayLabels = new Map(); // normalized -> Map<original, count>

    for (const term of rawTerms) {
      const cleaned = cleanKeyword(term);
      if (!cleaned) continue;
      const key = caseInsensitive ? cleaned.toLowerCase() : cleaned;
      if (customStopwords.has(key) || customStopwords.has(cleaned.toLowerCase())) continue;

      counts.set(key, (counts.get(key) || 0) + 1);
      if (!displayLabels.has(key)) displayLabels.set(key, new Map());
      const variantMap = displayLabels.get(key);
      variantMap.set(cleaned, (variantMap.get(cleaned) || 0) + 1);
    }

    const ranked = Array.from(counts.entries())
      .map(([key, count]) => {
        // Pick most frequent original casing
        let bestText = key;
        let bestCount = -1;
        for (const [variant, vCount] of displayLabels.get(key).entries()) {
          if (vCount > bestCount) {
            bestCount = vCount;
            bestText = variant;
          }
        }
        return { text: bestText, count };
      })
      .sort((a, b) => b.count - a.count);

    return { totalMentions: rawTerms.length, uniqueTerms: ranked.length, ranked };
  }

  function renderCloudAndTable() {
    if (activeLayout) {
      activeLayout.stop();
      activeLayout = null;
    }

    const { totalMentions, uniqueTerms, ranked } = computeFrequencies();
    const topItems = ranked.slice(0, maxWords);
    lastRenderedWords = topItems;

    els.title.textContent = `Keyword Cloud · ${currentFrom}–${currentTo}`;
    els.summary.textContent = `${uniqueTerms.toLocaleString()} unique · ${totalMentions.toLocaleString()} mentions`;

    // Render frequency table
    els.freqList.innerHTML = '';
    const maxCount = topItems.length ? topItems[0].count : 1;
    topItems.forEach((item, idx) => {
      const row = document.createElement('div');
      row.className = 'freq-row';
      row.title = `Search "${item.text}" on CumInCAD`;
      row.innerHTML = `
        <span class="freq-rank">${idx + 1}</span>
        <div class="freq-word-wrap">
          <span class="freq-word">${escapeHtml(item.text)}</span>
          <div class="freq-bar-track">
            <div class="freq-bar-fill" style="width:${Math.max(4, (item.count / maxCount) * 100).toFixed(1)}%"></div>
          </div>
        </div>
        <span class="freq-count">${item.count}</span>
      `;
      row.addEventListener('click', () => {
        window.open(
          `https://papers.cumincad.org/cgi-bin/works/Search?search=${encodeURIComponent(item.text)}`,
          '_blank',
          'noopener,noreferrer'
        );
      });
      els.freqList.appendChild(row);
    });

    // Clear old svg (keep tooltip)
    els.svgWrap.querySelectorAll('svg, .wc-empty').forEach((n) => n.remove());

    if (topItems.length === 0) {
      const msg = document.createElement('div');
      msg.className = 'wc-empty';
      msg.style.color = 'var(--ink-muted)';
      msg.textContent = 'No keywords available after filtering.';
      els.svgWrap.appendChild(msg);
      return;
    }

    const w = Math.max(540, Math.min(920, els.svgWrap.clientWidth - 24 || 760));
    const h = 520;
    const minC = topItems[topItems.length - 1].count;
    const maxC = topItems[0].count;
    const sizeScale = d3.scaleSqrt()
      .domain([minC === maxC ? 0 : minC, maxC])
      .range([13 * fontScale, 56 * fontScale]);

    const cloudWords = topItems.map((d, i) => ({
      text: d.text,
      count: d.count,
      rank: i + 1,
      size: sizeScale(d.count),
    }));

    activeLayout = d3.layout.cloud()
      .size([w, h])
      .words(cloudWords)
      .padding(4)
      .rotate(() => (rotationMode === 'mixed' ? (Math.random() < 0.25 ? 90 : 0) : 0))
      .font('Inter, -apple-system, sans-serif')
      .fontWeight((d) => (d.rank <= 8 ? 700 : d.rank <= 25 ? 600 : 500))
      .fontSize((d) => d.size)
      .on('end', (placed) => {
        els.svgWrap.querySelectorAll('svg').forEach((n) => n.remove());
        const svg = d3.select(els.svgWrap)
          .append('svg')
          .attr('id', 'wc-svg')
          .attr('viewBox', `0 0 ${w} ${h}`)
          .attr('width', w)
          .attr('height', h)
          .attr('font-family', 'Inter, -apple-system, sans-serif')
          .attr('text-anchor', 'middle');

        const g = svg.append('g').attr('transform', `translate(${w / 2},${h / 2})`);

        g.selectAll('text')
          .data(placed)
          .join('text')
          .attr('class', 'wc-word')
          .style('font-size', (d) => `${d.size}px`)
          .style('font-weight', (d) => (d.rank <= 8 ? 700 : d.rank <= 25 ? 600 : 500))
          .style('fill', (d, i) => CLOUD_PALETTE[i % CLOUD_PALETTE.length])
          .attr('transform', (d) => `translate(${d.x},${d.y}) rotate(${d.rotate})`)
          .text((d) => d.text)
          .on('mousemove', (event, d) => {
            const rect = els.svgWrap.getBoundingClientRect();
            const sx = event.clientX - rect.left;
            const sy = event.clientY - rect.top;
            els.tooltip.hidden = false;
            els.tooltip.innerHTML = `
              <div class="tt-title">${escapeHtml(d.text)}</div>
              <div class="tt-metrics">Rank #${d.rank} · ${d.count} occurrences (click to search)</div>
            `;
            els.tooltip.style.left = `${Math.min(rect.width - 230, Math.max(8, sx + 12))}px`;
            els.tooltip.style.top = `${Math.max(8, sy - 44)}px`;
          })
          .on('mouseleave', () => {
            els.tooltip.hidden = true;
          })
          .on('click', (_event, d) => {
            window.open(
              `https://papers.cumincad.org/cgi-bin/works/Search?search=${encodeURIComponent(d.text)}`,
              '_blank',
              'noopener,noreferrer'
            );
          });
      });

    activeLayout.start();
  }

  async function loadKeywords(from, to, conf) {
    const seq = ++loadSeq;
    const url = WORDCLOUD_CONFIG.csvPath(from, to, conf);
    els.loading.hidden = false;

    try {
      let terms = cache.get(url);
      if (!terms) {
        const res = await fetch(url);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const text = await res.text();
        const lines = text.split(/\r?\n/);
        // Strip the CSV header row ("target") cleanly
        terms = lines
          .map((l) => l.trim())
          .filter((l, idx) => l && !(idx === 0 && l.toLowerCase() === 'target'));
        cache.set(url, terms);
      }

      if (seq !== loadSeq) return;
      rawTerms = terms;
      renderCloudAndTable();
    } catch (err) {
      if (seq !== loadSeq) return;
      console.error('Failed to load word cloud CSV:', err);
      els.summary.textContent = 'Load error';
      showToast(`Could not load keywords for ${from}–${to}.`);
    } finally {
      if (seq === loadSeq) els.loading.hidden = true;
    }
  }

  // Event bindings
  els.sidebarToggle.addEventListener('click', () => els.sidebar.classList.toggle('is-open'));

  els.conf.addEventListener('change', () => {
    onRouteChange({ conf: els.conf.value, from: currentFrom, to: currentTo });
  });

  els.yearFrom.addEventListener('change', () => {
    const f = Number(els.yearFrom.value);
    const t = Math.max(f, Number(els.yearTo.value));
    onRouteChange({ conf: currentConf, from: f, to: t });
  });

  els.yearTo.addEventListener('change', () => {
    const f = Number(els.yearFrom.value);
    const t = Math.max(f, Number(els.yearTo.value));
    onRouteChange({ conf: currentConf, from: f, to: t });
  });

  els.maxWords.addEventListener('input', () => {
    maxWords = Number(els.maxWords.value);
    els.maxVal.textContent = String(maxWords);
  });
  els.maxWords.addEventListener('change', renderCloudAndTable);

  els.fontScale.addEventListener('input', () => {
    fontScale = Number(els.fontScale.value);
    els.scaleVal.textContent = `${fontScale.toFixed(1)}x`;
  });
  els.fontScale.addEventListener('change', renderCloudAndTable);

  els.rotation.addEventListener('change', () => {
    rotationMode = els.rotation.value;
    renderCloudAndTable();
  });

  els.caseMerge.addEventListener('change', () => {
    caseInsensitive = els.caseMerge.checked;
    renderCloudAndTable();
  });

  els.applyStopwords.addEventListener('click', () => {
    customStopwords = new Set(
      els.stopwords.value
        .split(/[,\n]+/)
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean)
    );
    renderCloudAndTable();
    showToast('Stopwords updated.');
  });

  els.exportSvg.addEventListener('click', () => {
    const svgEl = els.svgWrap.querySelector('svg');
    if (!svgEl) return;
    const serialized = new XMLSerializer().serializeToString(svgEl);
    downloadBlob(
      new Blob([`<?xml version="1.0" encoding="UTF-8"?>\n${serialized}`], { type: 'image/svg+xml;charset=utf-8' }),
      `cadvis-wordcloud-${currentConf}-${currentFrom}-${currentTo}.svg`
    );
    showToast('Exported Word Cloud SVG.');
  });

  return {
    activate({ conf = 'all', from, to }) {
      currentConf = conf;
      currentFrom = from;
      currentTo = to;
      populateYearControls();
      const key = `${from >= PIPELINE_RANGE.minYear ? conf : 'archive'}:${from}:${to}`;
      if (key !== lastLoadedKey) {
        lastLoadedKey = key;
        loadKeywords(from, to, conf);
      } else if (lastRenderedWords.length === 0 && rawTerms.length > 0) {
        renderCloudAndTable();
      }
    },
  };
}
