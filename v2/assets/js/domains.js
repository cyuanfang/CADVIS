/**
 * CADVIS v2 — Multi-Conference Domain Category, Cross-Conference Comparison & Researcher Analysis
 * Consumes ./data/conferences/{conf}/domains_summary.json and ./data/conferences_comparison.json
 */

import { CONFERENCES, showToast } from './main.js';

function escapeHtml(s) {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function createDomainsController(container, { onRouteChange, onOpenAuthorInNetwork, onOpenCitationNetwork }) {
  const summaryCache = new Map();
  let comparisonData = null;

  let currentConf = 'all';
  let summary = null;
  let selectedDomainId = null;
  let chartMode = 'lines'; // lines | bars | compare
  let researcherFilter = '';

  container.innerHTML = `
    <div class="workspace-toolbar" id="dom-toolbar">
      <div class="toolbar-group">
        <button type="button" class="btn btn-sm mobile-sidebar-btn" id="dom-sidebar-toggle">Domains</button>
        <div class="segmented" role="tablist" aria-label="Conference filter" id="dom-conf-tabs">
          ${CONFERENCES.map((c) => `<button type="button" data-conf="${c.id}" id="dom-conf-${c.id}">${c.label}</button>`).join('')}
        </div>
        <div class="segmented" role="tablist" aria-label="Chart mode" id="dom-chart-tabs">
          <button type="button" data-mode="lines" class="is-active" id="dom-mode-lines">Yearly Trends</button>
          <button type="button" data-mode="bars" id="dom-mode-bars">Domain Share</button>
          <button type="button" data-mode="compare" id="dom-mode-compare">Conference Compare</button>
        </div>
      </div>
      <div class="toolbar-group">
        <button type="button" class="btn btn-sm btn-primary" id="dom-open-citations">Open Citation Network &rarr;</button>
      </div>
    </div>

    <div class="workspace-body">
      <aside class="workspace-sidebar" id="dom-sidebar" aria-label="CAD Research Domains">
        <div class="panel-card" style="display:flex; flex-direction:column; gap:8px;">
          <div class="panel-title" style="margin-bottom:0;">
            <span>Research Domains</span>
            <span class="control-val" id="dom-count-badge">10</span>
          </div>
          <div class="domain-list" id="dom-list"></div>
        </div>

        <div class="panel-card" id="dom-enrichment-card">
          <div class="panel-title"><span>OpenAlex Enrichment</span></div>
          <div id="dom-enrichment-body" style="font-size:12px; color:var(--ink-secondary); line-height:1.55;">
            Loading enrichment coverage...
          </div>
        </div>

        <div class="panel-card" id="dom-inst-card" hidden>
          <div class="panel-title"><span>Top Institutions</span></div>
          <div id="dom-inst-list" style="display:flex; flex-direction:column; gap:5px; font-size:12px;"></div>
        </div>
      </aside>

      <div class="trends-stage" id="dom-stage" style="position:relative;">
        <div class="trend-chart-card">
          <div class="card-header">
            <h2 id="dom-chart-title">CAAD Domain Evolution (2023–2026)</h2>
            <span class="card-header-sub" id="dom-meta-summary">Loading pipeline summary...</span>
          </div>
          <div class="trend-chart-body" id="dom-chart-body">
            <div class="graph-tooltip" id="dom-tooltip" hidden></div>
          </div>
        </div>

        <div class="domain-detail-grid" id="dom-detail-grid">
          <div class="wc-table-card">
            <div class="card-header">
              <h2 id="dom-researchers-title">Key Researchers</h2>
              <input type="text" class="field-input" id="dom-researcher-search" placeholder="Filter researcher..." style="height:28px; width:165px; font-size:12px;">
            </div>
            <div class="domain-panel-body" id="dom-researchers-list"></div>
          </div>

          <div class="wc-table-card">
            <div class="card-header">
              <h2 id="dom-papers-title">Representative Papers &amp; Keywords</h2>
              <span class="card-header-sub" id="dom-papers-sub">Direct CumInCAD &amp; DOI links</span>
            </div>
            <div class="domain-panel-body" id="dom-papers-body"></div>
          </div>
        </div>

        <div class="loading-overlay" id="dom-loading" hidden>
          <div class="spinner"></div>
          <span>Loading multi-conference analysis...</span>
        </div>
      </div>
    </div>
  `;

  const els = {
    sidebar: container.querySelector('#dom-sidebar'),
    sidebarToggle: container.querySelector('#dom-sidebar-toggle'),
    openCitations: container.querySelector('#dom-open-citations'),
    metaSummary: container.querySelector('#dom-meta-summary'),
    countBadge: container.querySelector('#dom-count-badge'),
    domList: container.querySelector('#dom-list'),
    enrichmentBody: container.querySelector('#dom-enrichment-body'),
    instCard: container.querySelector('#dom-inst-card'),
    instList: container.querySelector('#dom-inst-list'),
    chartTitle: container.querySelector('#dom-chart-title'),
    chartBody: container.querySelector('#dom-chart-body'),
    tooltip: container.querySelector('#dom-tooltip'),
    researchersTitle: container.querySelector('#dom-researchers-title'),
    researcherSearch: container.querySelector('#dom-researcher-search'),
    researchersList: container.querySelector('#dom-researchers-list'),
    papersTitle: container.querySelector('#dom-papers-title'),
    papersSub: container.querySelector('#dom-papers-sub'),
    papersBody: container.querySelector('#dom-papers-body'),
    loading: container.querySelector('#dom-loading'),
  };

  function getSelectedDomain() {
    if (!summary || !selectedDomainId) return null;
    return summary.domains.find((d) => d.id === selectedDomainId) || null;
  }

  function renderDomainSidebar() {
    if (!summary) return;
    els.countBadge.textContent = String(summary.domains.length);
    els.domList.innerHTML = '';

    const allBtn = document.createElement('button');
    allBtn.type = 'button';
    allBtn.className = `domain-item${selectedDomainId === null ? ' is-active' : ''}`;
    allBtn.innerHTML = `
      <span class="domain-item-left">
        <span class="author-swatch" style="background:var(--ink-primary);"></span>
        <span class="domain-item-name">All Domains Overview</span>
      </span>
      <span class="author-stat-num">${summary.total_papers}</span>
    `;
    allBtn.addEventListener('click', () => {
      selectedDomainId = null;
      renderAll();
    });
    els.domList.appendChild(allBtn);

    summary.domains.forEach((d) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `domain-item${selectedDomainId === d.id ? ' is-active' : ''}`;
      btn.innerHTML = `
        <span class="domain-item-left">
          <span class="author-swatch" style="background:${d.color};"></span>
          <span class="domain-item-name" title="${escapeHtml(d.label)}">${escapeHtml(d.label)}</span>
        </span>
        <span class="author-stat-num">${d.total_papers}</span>
      `;
      btn.addEventListener('click', () => {
        selectedDomainId = d.id;
        renderAll();
      });
      els.domList.appendChild(btn);
    });

    const enr = summary.enrichment || { with_abstract: 0, with_references: 0, abstract_pct: 0, references_pct: 0 };
    els.enrichmentBody.innerHTML = `
      <div><strong>${enr.with_abstract.toLocaleString()}</strong> papers with abstracts (${enr.abstract_pct}%)</div>
      <div><strong>${enr.with_references.toLocaleString()}</strong> papers with citation refs (${enr.references_pct}%)</div>
      <div style="margin-top:6px; color:var(--ink-muted); font-size:11.5px;">Source: Crossref 10.52842 + OpenAlex</div>
    `;

    const insts = summary.top_institutions || [];
    if (insts.length > 0) {
      els.instCard.hidden = false;
      els.instList.innerHTML = insts.slice(0, 8).map((i) => `
        <div style="display:flex; justify-content:space-between; gap:8px;">
          <span style="overflow:hidden; text-overflow:ellipsis; white-space:nowrap;" title="${escapeHtml(i.name)}">${escapeHtml(i.name)}</span>
          <span class="author-stat-num">${i.papers}</span>
        </div>
      `).join('');
    } else {
      els.instCard.hidden = true;
    }
  }

  function renderConferenceComparisonChart() {
    if (!comparisonData) return;
    const containerW = Math.max(520, (els.chartBody.clientWidth || 860) - 40);
    const confs = comparisonData.conferences;
    const confColors = { caadria: '#0f766e', ecaade: '#2563eb', acadia: '#c2410c', sigradi: '#b45309' };

    const domains = comparisonData.domains;
    const margin = { top: 28, right: 24, bottom: 32, left: 196 };
    const width = containerW - margin.left - margin.right;
    const rowH = 32;
    const height = domains.length * rowH;

    const maxPct = d3.max(confs, (c) => d3.max(domains, (d) => c.domain_pct[d.id] || 0)) || 40;
    const x = d3.scaleLinear().domain([0, Math.min(100, maxPct * 1.15)]).range([0, width]);
    const y0 = d3.scaleBand().domain(domains.map((d) => d.label)).range([0, height]).padding(0.2);
    const y1 = d3.scaleBand().domain(confs.map((c) => c.id)).range([0, y0.bandwidth()]).padding(0.12);

    const svg = d3.select(els.chartBody)
      .append('svg')
      .attr('id', 'dom-chart-svg')
      .attr('viewBox', `0 0 ${containerW} ${height + margin.top + margin.bottom}`)
      .attr('width', '100%')
      .attr('height', height + margin.top + margin.bottom)
      .attr('font-family', 'Inter, -apple-system, sans-serif');

    // Legend at top
    const legend = svg.append('g').attr('transform', `translate(${margin.left}, 12)`);
    confs.forEach((c, idx) => {
      const gx = idx * 145;
      legend.append('rect').attr('x', gx).attr('y', -8).attr('width', 10).attr('height', 10).attr('rx', 2).attr('fill', confColors[c.id] || '#475569');
      legend.append('text').attr('x', gx + 15).attr('y', 1).attr('font-size', 11.5).attr('fill', '#181a1f').text(`${c.label} (${c.total_papers})`);
    });

    const g = svg.append('g').attr('transform', `translate(${margin.left},${margin.top})`);

    g.append('g')
      .attr('transform', `translate(0,${height})`)
      .call(d3.axisBottom(x).ticks(6).tickFormat((v) => `${v}%`))
      .call((s) => {
        s.select('.domain').attr('stroke', '#d0ccc0');
        s.selectAll('text').attr('fill', '#4b5260').attr('font-size', 11);
      });

    g.append('g')
      .call(d3.axisLeft(y0).tickSize(0))
      .call((s) => {
        s.select('.domain').remove();
        s.selectAll('text').attr('fill', '#181a1f').attr('font-size', 11.5).attr('dx', '-6');
      });

    domains.forEach((dom) => {
      const rowG = g.append('g').attr('transform', `translate(0,${y0(dom.label)})`);
      confs.forEach((c) => {
        const pct = c.domain_pct[dom.id] || 0;
        const cnt = c.domain_counts[dom.id] || 0;
        rowG.append('rect')
          .attr('y', y1(c.id))
          .attr('x', 0)
          .attr('height', y1.bandwidth())
          .attr('width', x(pct))
          .attr('rx', 2)
          .attr('fill', confColors[c.id] || '#475569')
          .attr('opacity', !selectedDomainId || selectedDomainId === dom.id ? 0.9 : 0.22)
          .style('cursor', 'pointer')
          .on('mousemove', (event) => {
            const rect = els.chartBody.getBoundingClientRect();
            els.tooltip.hidden = false;
            els.tooltip.innerHTML = `
              <div class="tt-title">${escapeHtml(c.label)} · ${escapeHtml(dom.label)}</div>
              <div class="tt-metrics">${pct}% of ${c.label} (${cnt} / ${c.total_papers} papers)</div>
            `;
            els.tooltip.style.left = `${Math.min(rect.width - 250, Math.max(8, event.clientX - rect.left + 12))}px`;
            els.tooltip.style.top = `${Math.max(8, event.clientY - rect.top - 42)}px`;
          })
          .on('mouseleave', () => { els.tooltip.hidden = true; })
          .on('click', () => {
            selectedDomainId = selectedDomainId === dom.id ? null : dom.id;
            renderAll();
          });
      });
    });
  }

  function renderEvolutionChart() {
    if (!summary) return;
    els.chartBody.querySelectorAll('svg').forEach((n) => n.remove());

    if (chartMode === 'compare' && comparisonData) {
      els.chartTitle.textContent = 'Domain Emphasis Across Sibling Conferences (% Share · 2023–2026)';
      renderConferenceComparisonChart();
      return;
    }

    const containerW = Math.max(460, (els.chartBody.clientWidth || 840) - 40);
    const years = summary.years;

    if (chartMode === 'bars') {
      const margin = { top: 12, right: 44, bottom: 26, left: 196 };
      const width = containerW - margin.left - margin.right;
      const barH = 26;
      const height = summary.domains.length * barH + 10;

      const maxVal = d3.max(summary.domains, (d) => d.total_papers) || 1;
      const x = d3.scaleLinear().domain([0, maxVal * 1.1]).range([0, width]);
      const y = d3.scaleBand().domain(summary.domains.map((d) => d.label)).range([0, height]).padding(0.28);

      const svg = d3.select(els.chartBody)
        .append('svg')
        .attr('id', 'dom-chart-svg')
        .attr('viewBox', `0 0 ${containerW} ${height + margin.top + margin.bottom}`)
        .attr('width', '100%')
        .attr('height', height + margin.top + margin.bottom)
        .attr('font-family', 'Inter, -apple-system, sans-serif');

      const g = svg.append('g').attr('transform', `translate(${margin.left},${margin.top})`);

      g.append('g')
        .attr('transform', `translate(0,${height})`)
        .call(d3.axisBottom(x).ticks(6))
        .call((s) => {
          s.select('.domain').attr('stroke', '#d0ccc0');
          s.selectAll('text').attr('fill', '#4b5260').attr('font-size', 11);
        });

      g.append('g')
        .call(d3.axisLeft(y).tickSize(0))
        .call((s) => {
          s.select('.domain').remove();
          s.selectAll('text').attr('fill', '#181a1f').attr('font-size', 12).attr('dx', '-6');
        });

      g.selectAll('rect')
        .data(summary.domains)
        .join('rect')
        .attr('y', (d) => y(d.label))
        .attr('x', 0)
        .attr('height', y.bandwidth())
        .attr('width', (d) => x(d.total_papers))
        .attr('rx', 4)
        .attr('fill', (d) => d.color)
        .attr('opacity', (d) => (!selectedDomainId || selectedDomainId === d.id ? 0.92 : 0.25))
        .style('cursor', 'pointer')
        .on('click', (_e, d) => {
          selectedDomainId = selectedDomainId === d.id ? null : d.id;
          renderAll();
        });

      g.selectAll('.bar-val')
        .data(summary.domains)
        .join('text')
        .attr('class', 'bar-val')
        .attr('x', (d) => x(d.total_papers) + 7)
        .attr('y', (d) => y(d.label) + y.bandwidth() / 2 + 4)
        .attr('font-size', 11.5)
        .attr('font-family', 'JetBrains Mono, monospace')
        .attr('fill', '#4b5260')
        .text((d) => d.total_papers);
      return;
    }

    // Yearly evolution line chart
    const margin = { top: 18, right: 26, bottom: 34, left: 48 };
    const width = containerW - margin.left - margin.right;
    const height = 260 - margin.top - margin.bottom;

    const maxY = d3.max(summary.domains, (d) => d3.max(years, (yr) => d.yearly[String(yr)] || 0)) || 10;
    const x = d3.scalePoint().domain(years).range([0, width]).padding(0.2);
    const y = d3.scaleLinear().domain([0, maxY * 1.12]).nice().range([height, 0]);

    const svg = d3.select(els.chartBody)
      .append('svg')
      .attr('id', 'dom-chart-svg')
      .attr('viewBox', `0 0 ${containerW} ${height + margin.top + margin.bottom}`)
      .attr('width', '100%')
      .attr('height', height + margin.top + margin.bottom)
      .attr('font-family', 'Inter, -apple-system, sans-serif');

    const g = svg.append('g').attr('transform', `translate(${margin.left},${margin.top})`);

    g.append('g')
      .call(d3.axisLeft(y).ticks(5).tickSize(-width).tickFormat(''))
      .call((s) => {
        s.select('.domain').remove();
        s.selectAll('line').attr('stroke', '#e4e1d8').attr('stroke-dasharray', '3,3');
      });

    g.append('g')
      .attr('transform', `translate(0,${height})`)
      .call(d3.axisBottom(x))
      .call((s) => {
        s.select('.domain').attr('stroke', '#c8c4b8');
        s.selectAll('text').attr('fill', '#4b5260').attr('font-size', 12).attr('font-family', 'JetBrains Mono, monospace');
      });

    g.append('g')
      .call(d3.axisLeft(y).ticks(5))
      .call((s) => {
        s.select('.domain').remove();
        s.selectAll('text').attr('fill', '#4b5260').attr('font-size', 11.5);
      });

    const lineGen = d3.line()
      .x((pt) => x(pt.year))
      .y((pt) => y(pt.count))
      .curve(d3.curveMonotoneX);

    summary.domains.forEach((d) => {
      const pts = years.map((yr) => ({ year: yr, count: d.yearly[String(yr)] || 0, domain: d }));
      const isFocused = !selectedDomainId || selectedDomainId === d.id;

      g.append('path')
        .datum(pts)
        .attr('fill', 'none')
        .attr('stroke', d.color)
        .attr('stroke-width', selectedDomainId === d.id ? 3.2 : 2)
        .attr('opacity', isFocused ? 0.92 : 0.16)
        .attr('d', lineGen)
        .style('cursor', 'pointer')
        .on('click', () => {
          selectedDomainId = selectedDomainId === d.id ? null : d.id;
          renderAll();
        });

      g.selectAll(null)
        .data(pts)
        .join('circle')
        .attr('cx', (pt) => x(pt.year))
        .attr('cy', (pt) => y(pt.count))
        .attr('r', selectedDomainId === d.id ? 4.5 : 3.2)
        .attr('fill', d.color)
        .attr('stroke', '#ffffff')
        .attr('stroke-width', 1.2)
        .attr('opacity', isFocused ? 1 : 0.18)
        .style('cursor', 'pointer')
        .on('mousemove', (event, pt) => {
          const rect = els.chartBody.getBoundingClientRect();
          els.tooltip.hidden = false;
          els.tooltip.innerHTML = `
            <div class="tt-title">${escapeHtml(d.label)}</div>
            <div class="tt-metrics">${pt.year}: ${pt.count} papers (total ${d.total_papers})</div>
          `;
          els.tooltip.style.left = `${Math.min(rect.width - 230, Math.max(8, event.clientX - rect.left + 12))}px`;
          els.tooltip.style.top = `${Math.max(8, event.clientY - rect.top - 42)}px`;
        })
        .on('mouseleave', () => { els.tooltip.hidden = true; })
        .on('click', () => {
          selectedDomainId = selectedDomainId === d.id ? null : d.id;
          renderAll();
        });
    });
  }

  function renderDetails() {
    if (!summary) return;
    const dom = getSelectedDomain();
    const q = researcherFilter.trim().toLowerCase();

    if (!dom) {
      if (chartMode !== 'compare') {
        els.chartTitle.textContent = `${summary.conference} Domain Evolution (${summary.from_year}–${summary.to_year})`;
      }
      els.researchersTitle.textContent = `Top Researchers (${summary.conference})`;
      els.papersTitle.textContent = currentConf === 'all' && comparisonData
        ? 'Cross-Conference Bridge Scholars & Intersections'
        : 'Cross-Domain Bridges';
      els.papersSub.textContent = 'Select a domain on the left to inspect papers & abstracts';

      const researchers = summary.top_researchers.filter((r) => !q || r.name.toLowerCase().includes(q));
      els.researchersList.innerHTML = '';
      if (researchers.length === 0) {
        els.researchersList.innerHTML = '<div style="padding:18px;color:var(--ink-muted);font-size:12.5px;">No matching researchers.</div>';
      } else {
        researchers.slice(0, 35).forEach((r) => {
          const card = document.createElement('div');
          card.className = 'researcher-card';
          const domainPills = r.domains
            .slice(0, 3)
            .map((dm) => `<span class="mini-pill" style="border-color:${dm.color}40; color:${dm.color};">${escapeHtml(dm.label)} (${dm.count})</span>`)
            .join('');
          const confTags = (r.conferences || []).join(' · ');
          const coText = r.top_coauthors.slice(0, 3).map((c) => c.name).join(', ');
          card.innerHTML = `
            <div class="researcher-head">
              <div>
                <strong>${escapeHtml(r.name)}</strong>
                <span class="researcher-meta">${r.papers} papers${confTags ? ` · ${escapeHtml(confTags)}` : ''}</span>
              </div>
              <button type="button" class="btn btn-xs" data-open-author="${escapeHtml(r.name)}">Network &rarr;</button>
            </div>
            <div class="mini-pill-row">${domainPills}</div>
            ${coText ? `<div class="researcher-co">Frequent co-authors: ${escapeHtml(coText)}</div>` : ''}
          `;
          card.querySelector('[data-open-author]').addEventListener('click', () => {
            onOpenAuthorInNetwork(r.name, currentConf, summary.from_year, summary.to_year);
          });
          els.researchersList.appendChild(card);
        });
      }

      const domMap = new Map(summary.domains.map((d) => [d.id, d]));
      const pairs = summary.domain_cooccurrence.slice(0, 8);
      const bridgeHtml = currentConf === 'all' && comparisonData?.bridge_authors?.length
        ? `
          <p style="font-size:12.5px; color:var(--ink-secondary); margin:0 0 8px;">
            <strong>Cross-Conference Scholars</strong> publishing across multiple CAAD associations:
          </p>
          <div class="cooccur-list" style="margin-bottom:16px;">
            ${comparisonData.bridge_authors.slice(0, 8).map((b) => `
              <div class="cooccur-row">
                <div>
                  <strong>${escapeHtml(b.name)}</strong>
                  <span style="color:var(--ink-muted); font-size:11.5px; margin-left:6px;">${escapeHtml(b.conferences.join(' + '))}</span>
                </div>
                <span class="author-stat-num">${b.total_papers} papers</span>
              </div>
            `).join('')}
          </div>
        `
        : '';

      els.papersBody.innerHTML = `
        ${bridgeHtml}
        <p style="font-size:12.5px; color:var(--ink-secondary); margin:0 0 8px;">
          <strong>Strongest Interdisciplinary Intersections</strong> across ${summary.total_papers.toLocaleString()} papers:
        </p>
        <div class="cooccur-list">
          ${pairs.map((p) => {
            const d1 = domMap.get(p.source);
            const d2 = domMap.get(p.target);
            if (!d1 || !d2) return '';
            return `
              <div class="cooccur-row">
                <div class="cooccur-pair">
                  <span class="author-swatch" style="background:${d1.color};"></span>
                  <span>${escapeHtml(d1.label)}</span>
                  <span style="color:var(--ink-muted);">&times;</span>
                  <span class="author-swatch" style="background:${d2.color};"></span>
                  <span>${escapeHtml(d2.label)}</span>
                </div>
                <span class="author-stat-num">${p.weight} papers</span>
              </div>
            `;
          }).join('')}
        </div>
      `;
      return;
    }

    // Specific domain selected
    if (chartMode !== 'compare') {
      els.chartTitle.textContent = `${dom.label} · ${dom.total_papers} Papers (${summary.conference})`;
    }
    els.researchersTitle.textContent = `Core Researchers in ${dom.label}`;
    els.papersTitle.textContent = `Top & Recent Papers in ${dom.label}`;
    els.papersSub.textContent = `${dom.total_papers} tagged papers (sorted by citations & recency)`;

    const authorProfileMap = new Map(summary.top_researchers.map((r) => [r.name, r]));
    const domAuthors = dom.top_authors.filter((a) => !q || a.name.toLowerCase().includes(q));
    els.researchersList.innerHTML = '';
    if (domAuthors.length === 0) {
      els.researchersList.innerHTML = '<div style="padding:18px;color:var(--ink-muted);font-size:12.5px;">No matching researchers in this domain.</div>';
    } else {
      domAuthors.forEach((a) => {
        const profile = authorProfileMap.get(a.name);
        const card = document.createElement('div');
        card.className = 'researcher-card';
        const coText = profile?.top_coauthors?.slice(0, 3).map((c) => c.name).join(', ') || '';
        card.innerHTML = `
          <div class="researcher-head">
            <div>
              <strong>${escapeHtml(a.name)}</strong>
              <span class="researcher-meta">${a.papers} papers in domain${profile ? ` · ${profile.papers} total` : ''}</span>
            </div>
            <button type="button" class="btn btn-xs" data-open-author="${escapeHtml(a.name)}">Network &rarr;</button>
          </div>
          ${coText ? `<div class="researcher-co">Co-authors: ${escapeHtml(coText)}</div>` : ''}
        `;
        card.querySelector('[data-open-author]').addEventListener('click', () => {
          onOpenAuthorInNetwork(a.name, currentConf, summary.from_year, summary.to_year);
        });
        els.researchersList.appendChild(card);
      });
    }

    const kwChips = dom.top_keywords
      .map((k) => `<a class="mini-pill" href="https://papers.cumincad.org/cgi-bin/works/Search?search=${encodeURIComponent(k.name)}" target="_blank" rel="noopener noreferrer">${escapeHtml(k.name)} (${k.count})</a>`)
      .join('');

    const paperItems = dom.recent_papers
      .map((p) => `
        <article class="paper-row">
          <div class="paper-row-title">${escapeHtml(p.title)}</div>
          <div class="paper-row-meta">
            <strong>${escapeHtml(p.conference || summary.conference)} ${p.year}</strong>
            ${p.cited_by > 0 ? ` · <span style="color:var(--accent-secondary);font-weight:600;">Cited by ${p.cited_by}</span>` : ''}
            · <span>${escapeHtml((p.authors || []).join(', ') || 'Unknown')}</span>
          </div>
          ${p.abstract ? `<p style="font-size:12px; color:var(--ink-secondary); margin:5px 0 4px; line-height:1.5;">${escapeHtml(p.abstract)}</p>` : ''}
          <div class="paper-row-links">
            <a href="${escapeHtml(p.url)}" target="_blank" rel="noopener noreferrer">CumInCAD (${escapeHtml(p.id)}) &#8599;</a>
            <a href="https://doi.org/${encodeURIComponent(p.doi)}" target="_blank" rel="noopener noreferrer">DOI &#8599;</a>
          </div>
        </article>
      `)
      .join('');

    els.papersBody.innerHTML = `
      <p style="font-size:12.5px; color:var(--ink-secondary); margin:0 0 10px;">${escapeHtml(dom.description)}</p>
      <div class="mini-pill-row" style="margin-bottom:14px;">${kwChips}</div>
      <div class="paper-list">${paperItems}</div>
    `;
  }

  function renderAll() {
    container.querySelectorAll('#dom-conf-tabs button').forEach((b) => {
      b.classList.toggle('is-active', b.dataset.conf === currentConf);
    });
    container.querySelectorAll('#dom-chart-tabs button').forEach((b) => {
      b.classList.toggle('is-active', b.dataset.mode === chartMode);
    });
    renderDomainSidebar();
    renderEvolutionChart();
    renderDetails();
  }

  async function loadConferenceData(conf) {
    els.loading.hidden = false;
    try {
      let data = summaryCache.get(conf);
      if (!data) {
        const res = await fetch(`./data/conferences/${conf}/domains_summary.json`);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        data = await res.json();
        summaryCache.set(conf, data);
      }
      if (!comparisonData) {
        try {
          const cRes = await fetch('./data/conferences_comparison.json');
          if (cRes.ok) comparisonData = await cRes.json();
        } catch (_e) { /* optional */ }
      }
      summary = data;
      els.metaSummary.textContent = `${summary.total_papers.toLocaleString()} papers · ${summary.total_authors.toLocaleString()} researchers · ${summary.from_year}–${summary.to_year}`;
      renderAll();
    } catch (err) {
      console.error('Failed to load domains summary:', err);
      els.metaSummary.textContent = 'Pipeline data unavailable';
      showToast(`Could not load domain analysis for ${conf.toUpperCase()}.`);
    } finally {
      els.loading.hidden = true;
    }
  }

  els.sidebarToggle.addEventListener('click', () => els.sidebar.classList.toggle('is-open'));
  container.querySelectorAll('#dom-conf-tabs button').forEach((btn) => {
    btn.addEventListener('click', () => onRouteChange({ conf: btn.dataset.conf }));
  });
  container.querySelectorAll('#dom-chart-tabs button').forEach((btn) => {
    btn.addEventListener('click', () => {
      chartMode = btn.dataset.mode;
      renderAll();
    });
  });
  els.openCitations.addEventListener('click', () => {
    onOpenCitationNetwork(currentConf, summary?.from_year || 2023, summary?.to_year || 2026);
  });
  els.researcherSearch.addEventListener('input', () => {
    researcherFilter = els.researcherSearch.value;
    renderDetails();
  });

  window.addEventListener('resize', () => {
    if (!container.hidden && summary) renderEvolutionChart();
  });

  let lastConf = '';

  return {
    activate({ conf = 'all' } = {}) {
      currentConf = conf;
      if (conf !== lastConf) {
        lastConf = conf;
        loadConferenceData(conf);
      } else if (summary) {
        renderAll();
      }
    },
  };
}
