/**
 * CADVIS — Longitudinal Author Trends Module (D3 v7)
 * Visualizes ../Csv/Bchart.csv (Betweenness) and ../Csv/Pchart.csv (Publications)
 * with interactive multi-author comparison and searchable small multiples.
 */

import { TRENDS_CONFIG, showToast, downloadBlob } from './main.js';

const LINE_PALETTE = [
  '#0f766e', '#c2410c', '#2563eb', '#b45309', '#7c3aed',
  '#be123c', '#047857', '#0369a1', '#d97706', '#4f46e5',
  '#db2777', '#334155',
];

function escapeHtml(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function createTrendsController(container, onRouteChange) {
  const dataCache = new Map();
  let currentMetric = 'betweenness';
  let displayMode = 'compare'; // compare | grid
  let sortMode = 'peak'; // peak | latest | name
  let searchQuery = '';

  let authorsData = []; // Array<{ name, values: Array<{year, value}>, peak, latest }>
  let selectedAuthors = new Set();
  let yearDomain = [1996, 2022];

  container.innerHTML = `
    <div class="workspace-toolbar" id="tr-toolbar">
      <div class="toolbar-group">
        <button type="button" class="btn btn-sm mobile-sidebar-btn" id="tr-sidebar-toggle">Authors</button>
        <div class="segmented" role="tablist" aria-label="Trend metric" id="tr-metric-tabs">
          <button type="button" data-metric="betweenness" id="tr-tab-betweenness">Betweenness</button>
          <button type="button" data-metric="publication" id="tr-tab-publication">Publications</button>
        </div>

        <div class="segmented" role="tablist" aria-label="Display mode" id="tr-mode-tabs">
          <button type="button" data-mode="compare" class="is-active" id="tr-mode-compare">Compare Chart</button>
          <button type="button" data-mode="grid" id="tr-mode-grid">All Authors Grid</button>
        </div>
      </div>

      <div class="toolbar-group">
        <span class="toolbar-label">Sort</span>
        <select class="field-select" id="tr-sort">
          <option value="peak" selected>Highest Peak</option>
          <option value="latest">Latest Value (2022)</option>
          <option value="name">Alphabetical (A–Z)</option>
        </select>
        <button type="button" class="btn btn-sm" id="tr-export-svg">Export SVG</button>
      </div>
    </div>

    <div class="workspace-body">
      <aside class="workspace-sidebar" id="tr-sidebar" aria-label="Author selector">
        <div class="panel-card" style="display:flex; flex-direction:column; gap:10px;">
          <div class="panel-title" style="margin-bottom:0;">
            <span>Select Authors</span>
            <span class="control-val" id="tr-selected-count">0</span>
          </div>
          <div class="search-wrap">
            <input type="text" class="field-input" id="tr-search" placeholder="Filter 64 authors..." autocomplete="off">
          </div>
          <div style="display:flex; gap:6px;">
            <button type="button" class="btn btn-xs" id="tr-top-6" style="flex:1;">Top 6</button>
            <button type="button" class="btn btn-xs" id="tr-top-10" style="flex:1;">Top 10</button>
            <button type="button" class="btn btn-xs" id="tr-clear" style="flex:1;">Clear</button>
          </div>
          <div class="author-checklist" id="tr-checklist"></div>
        </div>
      </aside>

      <div class="trends-stage" id="tr-stage" style="position:relative;">
        <div class="trend-chart-card" id="tr-compare-panel">
          <div class="card-header">
            <div>
              <h2 id="tr-chart-title">Betweenness Centrality Over Time</h2>
            </div>
            <span class="card-header-sub" id="tr-chart-sub">Hover chart to inspect exact annual values</span>
          </div>
          <div class="trend-chart-body" id="tr-compare-body">
            <div class="graph-tooltip" id="tr-tooltip" hidden></div>
          </div>
          <div class="trend-legend" id="tr-legend"></div>
        </div>

        <div id="tr-grid-panel" hidden>
          <div class="multiples-grid" id="tr-multiples-grid"></div>
        </div>

        <div class="loading-overlay" id="tr-loading" hidden>
          <div class="spinner"></div>
          <span>Loading author time series...</span>
        </div>
      </div>
    </div>
  `;

  const els = {
    sidebar: container.querySelector('#tr-sidebar'),
    sidebarToggle: container.querySelector('#tr-sidebar-toggle'),
    sort: container.querySelector('#tr-sort'),
    exportSvg: container.querySelector('#tr-export-svg'),
    selectedCount: container.querySelector('#tr-selected-count'),
    search: container.querySelector('#tr-search'),
    top6: container.querySelector('#tr-top-6'),
    top10: container.querySelector('#tr-top-10'),
    clear: container.querySelector('#tr-clear'),
    checklist: container.querySelector('#tr-checklist'),
    comparePanel: container.querySelector('#tr-compare-panel'),
    chartTitle: container.querySelector('#tr-chart-title'),
    compareBody: container.querySelector('#tr-compare-body'),
    tooltip: container.querySelector('#tr-tooltip'),
    legend: container.querySelector('#tr-legend'),
    gridPanel: container.querySelector('#tr-grid-panel'),
    multiplesGrid: container.querySelector('#tr-multiples-grid'),
    loading: container.querySelector('#tr-loading'),
  };

  function getColorForAuthor(name) {
    const selectedList = Array.from(selectedAuthors);
    const idx = selectedList.indexOf(name);
    if (idx >= 0) return LINE_PALETTE[idx % LINE_PALETTE.length];
    return '#94a3b8';
  }

  function getSortedFilteredAuthors() {
    const q = searchQuery.trim().toLowerCase();
    const list = authorsData.filter((a) => !q || a.name.toLowerCase().includes(q));
    if (sortMode === 'name') {
      return [...list].sort((a, b) => a.name.localeCompare(b.name));
    }
    if (sortMode === 'latest') {
      return [...list].sort((a, b) => b.latest - a.latest);
    }
    return [...list].sort((a, b) => b.peak - a.peak);
  }

  function renderChecklist() {
    const cfg = TRENDS_CONFIG[currentMetric];
    const list = getSortedFilteredAuthors();
    els.selectedCount.textContent = `${selectedAuthors.size} selected`;
    els.checklist.innerHTML = '';

    list.forEach((a) => {
      const isSelected = selectedAuthors.has(a.name);
      const row = document.createElement('label');
      row.className = `author-check-item${isSelected ? ' is-selected' : ''}`;
      row.innerHTML = `
        <span class="author-check-left">
          <input type="checkbox" ${isSelected ? 'checked' : ''}>
          <span class="author-swatch" style="background:${isSelected ? getColorForAuthor(a.name) : 'transparent'}"></span>
          <span class="author-name-text" title="${escapeHtml(a.name)}">${escapeHtml(a.name)}</span>
        </span>
        <span class="author-stat-num">${cfg.formatValue(sortMode === 'latest' ? a.latest : a.peak)}</span>
      `;
      row.querySelector('input').addEventListener('change', (e) => {
        if (e.target.checked) {
          selectedAuthors.add(a.name);
        } else {
          selectedAuthors.delete(a.name);
        }
        renderAll();
      });
      els.checklist.appendChild(row);
    });
  }

  function renderCompareChart() {
    const cfg = TRENDS_CONFIG[currentMetric];
    els.chartTitle.textContent = `${cfg.label} · ${yearDomain[0]}–${yearDomain[1]}`;

    els.compareBody.querySelectorAll('svg, .tr-empty').forEach((n) => n.remove());
    els.legend.innerHTML = '';

    const activeSeries = authorsData.filter((a) => selectedAuthors.has(a.name));
    if (activeSeries.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'tr-empty';
      empty.style.cssText = 'padding: 60px 20px; text-align:center; color: var(--ink-muted);';
      empty.textContent = 'Select one or more authors from the sidebar to compare their trajectory.';
      els.compareBody.appendChild(empty);
      return;
    }

    const containerW = Math.max(460, (els.compareBody.clientWidth || 820) - 40);
    const margin = { top: 20, right: 24, bottom: 38, left: 64 };
    const width = containerW - margin.left - margin.right;
    const height = 430 - margin.top - margin.bottom;

    const maxY = d3.max(activeSeries, (s) => d3.max(s.values, (v) => v.value)) || 1;

    const x = d3.scaleLinear().domain(yearDomain).range([0, width]);
    const y = d3.scaleLinear().domain([0, maxY * 1.08]).nice().range([height, 0]);

    const svg = d3.select(els.compareBody)
      .append('svg')
      .attr('id', 'tr-compare-svg')
      .attr('viewBox', `0 0 ${containerW} ${height + margin.top + margin.bottom}`)
      .attr('width', '100%')
      .attr('height', height + margin.top + margin.bottom)
      .attr('font-family', 'Inter, -apple-system, sans-serif');

    const g = svg.append('g').attr('transform', `translate(${margin.left},${margin.top})`);

    // Subtle horizontal gridlines
    g.append('g')
      .attr('class', 'grid')
      .call(d3.axisLeft(y).ticks(6).tickSize(-width).tickFormat(''))
      .call((sel) => {
        sel.select('.domain').remove();
        sel.selectAll('line').attr('stroke', '#e4e1d8').attr('stroke-dasharray', '3,3');
      });

    // Axes (integer years with d3.format("d") — fixes "1,996" comma bug!)
    g.append('g')
      .attr('transform', `translate(0,${height})`)
      .call(d3.axisBottom(x).ticks(Math.min(14, yearDomain[1] - yearDomain[0])).tickFormat(d3.format('d')))
      .call((sel) => {
        sel.select('.domain').attr('stroke', '#c8c4b8');
        sel.selectAll('text').attr('fill', '#4b5260').attr('font-size', 11.5);
      });

    g.append('g')
      .call(d3.axisLeft(y).ticks(6))
      .call((sel) => {
        sel.select('.domain').remove();
        sel.selectAll('text').attr('fill', '#4b5260').attr('font-size', 11.5);
      });

    // Y axis title
    g.append('text')
      .attr('transform', 'rotate(-90)')
      .attr('y', -50)
      .attr('x', -height / 2)
      .attr('text-anchor', 'middle')
      .attr('fill', '#767d8a')
      .attr('font-size', 11.5)
      .text(cfg.yAxisLabel);

    const lineGen = d3.line()
      .x((d) => x(d.year))
      .y((d) => y(d.value))
      .curve(d3.curveMonotoneX);

    // Draw series lines & points
    activeSeries.forEach((s) => {
      const col = getColorForAuthor(s.name);
      g.append('path')
        .datum(s.values)
        .attr('fill', 'none')
        .attr('stroke', col)
        .attr('stroke-width', 2.2)
        .attr('d', lineGen);

      g.selectAll(null)
        .data(s.values)
        .join('circle')
        .attr('cx', (d) => x(d.year))
        .attr('cy', (d) => y(d.value))
        .attr('r', 2.6)
        .attr('fill', col);
    });

    // Interactive crosshair overlay
    const focusLine = g.append('line')
      .attr('y1', 0)
      .attr('y2', height)
      .attr('stroke', '#181a1f')
      .attr('stroke-width', 1)
      .attr('stroke-dasharray', '3,3')
      .style('opacity', 0);

    g.append('rect')
      .attr('width', width)
      .attr('height', height)
      .attr('fill', 'transparent')
      .on('mousemove', (event) => {
        const [mx] = d3.pointer(event);
        const year = Math.max(yearDomain[0], Math.min(yearDomain[1], Math.round(x.invert(mx))));
        focusLine.attr('x1', x(year)).attr('x2', x(year)).style('opacity', 0.45);

        const rows = activeSeries
          .map((s) => {
            const pt = s.values.find((v) => v.year === year);
            return pt ? { name: s.name, value: pt.value, color: getColorForAuthor(s.name) } : null;
          })
          .filter(Boolean)
          .sort((a, b) => b.value - a.value);

        if (rows.length === 0) {
          els.tooltip.hidden = true;
          return;
        }

        els.tooltip.hidden = false;
        els.tooltip.innerHTML = `
          <div class="tt-title">Year ${year}</div>
          ${rows.map((r) => `
            <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;margin-top:2px;">
              <span style="display:inline-flex;align-items:center;gap:5px;">
                <span style="width:7px;height:7px;border-radius:50%;background:${r.color};display:inline-block;"></span>
                <span>${escapeHtml(r.name)}</span>
              </span>
              <span class="tt-metrics">${cfg.formatValue(r.value)}</span>
            </div>
          `).join('')}
        `;

        const rect = els.compareBody.getBoundingClientRect();
        const px = event.clientX - rect.left;
        const py = event.clientY - rect.top;
        els.tooltip.style.left = `${px + 18 + 240 > rect.width ? Math.max(8, px - 245) : px + 16}px`;
        els.tooltip.style.top = `${Math.max(10, py - 24)}px`;
      })
      .on('mouseleave', () => {
        focusLine.style('opacity', 0);
        els.tooltip.hidden = true;
      });

    // Legend pills
    activeSeries.forEach((s) => {
      const pill = document.createElement('button');
      pill.type = 'button';
      pill.className = 'legend-pill';
      pill.title = 'Click to remove from comparison';
      pill.innerHTML = `
        <span class="author-swatch" style="background:${getColorForAuthor(s.name)}"></span>
        <span>${escapeHtml(s.name)}</span>
        <span style="color:var(--ink-muted);">&times;</span>
      `;
      pill.addEventListener('click', () => {
        selectedAuthors.delete(s.name);
        renderAll();
      });
      els.legend.appendChild(pill);
    });
  }

  function renderMultiplesGrid() {
    const cfg = TRENDS_CONFIG[currentMetric];
    const list = getSortedFilteredAuthors();
    els.multiplesGrid.innerHTML = '';

    if (list.length === 0) {
      els.multiplesGrid.innerHTML = `<div style="grid-column: 1 / -1; padding: 48px 20px; text-align: center; color: var(--ink-muted); background: var(--bg-surface); border: 1px solid var(--border-hairline); border-radius: var(--radius-md);">${authorsData.length === 0 ? `No data loaded for ${escapeHtml(cfg.label)}.` : 'No authors match your filter.'}</div>`;
      return;
    }

    const globalMaxY = d3.max(authorsData, (a) => a.peak) || 1;
    const w = 210;
    const h = 92;
    const pad = { top: 8, right: 8, bottom: 20, left: 6 };
    const x = d3.scaleLinear().domain(yearDomain).range([pad.left, w - pad.right]);
    const y = d3.scaleLinear().domain([0, globalMaxY]).range([h - pad.bottom, pad.top]);
    const areaGen = d3.area()
      .x((d) => x(d.year))
      .y0(h - pad.bottom)
      .y1((d) => y(d.value))
      .curve(d3.curveMonotoneX);
    const lineGen = d3.line()
      .x((d) => x(d.year))
      .y((d) => y(d.value))
      .curve(d3.curveMonotoneX);

    list.forEach((a) => {
      const isSelected = selectedAuthors.has(a.name);
      const col = isSelected ? getColorForAuthor(a.name) : '#0f766e';
      const card = document.createElement('div');
      card.className = `mini-chart-card${isSelected ? ' is-selected' : ''}`;
      card.title = 'Click to toggle in comparison chart';
      card.innerHTML = `
        <div class="mini-chart-head">
          <span class="mini-chart-name">${escapeHtml(a.name)}</span>
          <span class="mini-chart-peak">${cfg.formatValue(a.peak)}</span>
        </div>
        <svg viewBox="0 0 ${w} ${h}" width="100%" height="${h}">
          <line x1="${pad.left}" y1="${h - pad.bottom}" x2="${w - pad.right}" y2="${h - pad.bottom}" stroke="#e4e1d8" stroke-width="1"/>
          <path d="${areaGen(a.values) || ''}" fill="${col}" fill-opacity="0.12"/>
          <path d="${lineGen(a.values) || ''}" fill="none" stroke="${col}" stroke-width="1.8"/>
          <text x="${pad.left}" y="${h - 4}" font-size="10" fill="#767d8a" font-family="JetBrains Mono, monospace">${yearDomain[0]}</text>
          <text x="${w - pad.right}" y="${h - 4}" text-anchor="end" font-size="10" fill="#767d8a" font-family="JetBrains Mono, monospace">${yearDomain[1]}</text>
        </svg>
      `;
      card.addEventListener('click', () => {
        if (selectedAuthors.has(a.name)) {
          selectedAuthors.delete(a.name);
        } else {
          selectedAuthors.add(a.name);
        }
        renderAll();
      });
      els.multiplesGrid.appendChild(card);
    });
  }

  function renderAll() {
    els.comparePanel.hidden = displayMode !== 'compare';
    els.gridPanel.hidden = displayMode !== 'grid';

    container.querySelectorAll('#tr-metric-tabs button').forEach((b) => {
      b.classList.toggle('is-active', b.dataset.metric === currentMetric);
    });
    container.querySelectorAll('#tr-mode-tabs button').forEach((b) => {
      b.classList.toggle('is-active', b.dataset.mode === displayMode);
    });

    renderChecklist();
    if (displayMode === 'compare') {
      renderCompareChart();
    } else {
      renderMultiplesGrid();
    }
  }

  async function loadMetric(metric) {
    const cfg = TRENDS_CONFIG[metric];
    els.loading.hidden = false;

    try {
      let parsed = dataCache.get(metric);
      if (!parsed) {
        const rows = await d3.csv(cfg.csvPath, (d) => ({
          year: Number(d.year),
          name: String(d.name || '').trim(),
          value: Number(d.n),
        }));

        const valid = rows.filter((r) => r.name && Number.isFinite(r.year) && Number.isFinite(r.value));
        const grouped = d3.group(valid, (d) => d.name);
        const minY = d3.min(valid, (d) => d.year) || 1996;
        const maxY = d3.max(valid, (d) => d.year) || 2022;

        const series = Array.from(grouped.entries()).map(([name, vals]) => {
          const sorted = vals.sort((a, b) => a.year - b.year);
          const peak = d3.max(sorted, (d) => d.value) || 0;
          const latest = sorted[sorted.length - 1]?.value || 0;
          return { name, values: sorted, peak, latest };
        });

        parsed = { series, domain: [minY, maxY] };
        dataCache.set(metric, parsed);
      }

      authorsData = parsed.series;
      yearDomain = parsed.domain;

      // Default select Top 6 if none selected or if switching fresh
      if (selectedAuthors.size === 0) {
        [...authorsData]
          .sort((a, b) => b.peak - a.peak)
          .slice(0, 6)
          .forEach((a) => selectedAuthors.add(a.name));
      } else {
        // Retain only authors present in this dataset
        const validNames = new Set(authorsData.map((a) => a.name));
        selectedAuthors = new Set([...selectedAuthors].filter((n) => validNames.has(n)));
        if (selectedAuthors.size === 0) {
          [...authorsData].sort((a, b) => b.peak - a.peak).slice(0, 6).forEach((a) => selectedAuthors.add(a.name));
        }
      }

      renderAll();
    } catch (err) {
      console.error('Failed to load trend CSV:', err);
      const errHtml = `<div class="tr-empty" style="padding: 48px 20px; text-align:center; color: var(--accent-secondary);">Failed to load ${escapeHtml(cfg.label)} dataset (${escapeHtml(cfg.csvPath)}).</div>`;
      els.compareBody.querySelectorAll('svg, .tr-empty').forEach((n) => n.remove());
      els.compareBody.insertAdjacentHTML('beforeend', errHtml);
      els.multiplesGrid.innerHTML = errHtml;
      showToast(`Could not load ${cfg.label} data.`);
    } finally {
      els.loading.hidden = true;
    }
  }

  // Event bindings
  els.sidebarToggle.addEventListener('click', () => els.sidebar.classList.toggle('is-open'));

  container.querySelectorAll('#tr-metric-tabs button').forEach((btn) => {
    btn.addEventListener('click', () => {
      onRouteChange({ metric: btn.dataset.metric });
    });
  });

  container.querySelectorAll('#tr-mode-tabs button').forEach((btn) => {
    btn.addEventListener('click', () => {
      displayMode = btn.dataset.mode;
      renderAll();
    });
  });

  els.sort.addEventListener('change', () => {
    sortMode = els.sort.value;
    renderAll();
  });

  els.search.addEventListener('input', () => {
    searchQuery = els.search.value;
    renderChecklist();
    if (displayMode === 'grid') renderMultiplesGrid();
  });

  els.top6.addEventListener('click', () => {
    selectedAuthors = new Set(getSortedFilteredAuthors().slice(0, 6).map((a) => a.name));
    renderAll();
  });

  els.top10.addEventListener('click', () => {
    selectedAuthors = new Set(getSortedFilteredAuthors().slice(0, 10).map((a) => a.name));
    renderAll();
  });

  els.clear.addEventListener('click', () => {
    selectedAuthors.clear();
    renderAll();
  });

  els.exportSvg.addEventListener('click', () => {
    const svgEl = els.compareBody.querySelector('svg');
    if (!svgEl) {
      showToast('Switch to Compare Chart with at least 1 author selected to export SVG.');
      return;
    }
    const serialized = new XMLSerializer().serializeToString(svgEl);
    downloadBlob(
      new Blob([`<?xml version="1.0" encoding="UTF-8"?>\n${serialized}`], { type: 'image/svg+xml;charset=utf-8' }),
      `cadvis-trends-${currentMetric}.svg`
    );
    showToast('Exported Trend Chart SVG.');
  });

  window.addEventListener('resize', () => {
    if (!container.hidden && displayMode === 'compare' && authorsData.length > 0) {
      renderCompareChart();
    }
  });

  let lastLoadedMetric = '';

  return {
    activate({ metric }) {
      currentMetric = metric;
      if (metric !== lastLoadedMetric) {
        lastLoadedMetric = metric;
        loadMetric(metric);
      } else {
        renderAll();
      }
    },
  };
}
