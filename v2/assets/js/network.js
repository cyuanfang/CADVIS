/**
 * CADVIS — High-Performance Canvas Network Explorer (D3 v7 Force Simulation)
 * Handles Author (1996–2022), Paper (1996–2022), and Keyword (2008–2022) graphs.
 */

import { NETWORK_CONFIG, CONFERENCES, PIPELINE_RANGE, clampYearRange, showToast, downloadBlob } from './main.js';

const PALETTE = [
  '#0f766e', '#c2410c', '#2563eb', '#b45309', '#4f46e5',
  '#be123c', '#047857', '#7c2d12', '#0369a1', '#6d28d9',
  '#0d9488', '#ea580c', '#1d4ed8', '#ca8a04', '#9333ea',
  '#e11d48', '#15803d', '#0284c7', '#a16207', '#475569',
];

const DEFAULT_FORCES = {
  charge: { enabled: true, strength: -65, distanceMin: 4, distanceMax: 800 },
  collide: { enabled: true, strength: 0.75, radius: 6, iterations: 2 },
  link: { distance: 70, iterations: 1 },
};

const STATIC_NODE_RADIUS = 6;
const LARGE_GRAPH_DEFAULT_LIMIT = 450;

function formatMetric(v) {
  if (v === undefined || v === null || Number.isNaN(v)) return '0';
  if (v === 0) return '0';
  if (v < 0.0001) return v.toExponential(2);
  return v.toFixed(4);
}

function escapeXml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function createNetworkController(container, onRouteChange) {
  const cache = new Map();
  let loadSeq = 0;

  let currentType = 'author';
  let currentConf = 'all';
  let currentFrom = 2023;
  let currentTo = 2026;
  let pendingFocusName = null;

  let rawGraph = null;
  let visibleNodes = [];
  let visibleLinks = [];
  let adjacency = new Map(); // nodeId -> Array<{ node, weight }>
  let maxGraphWeight = 1;

  let nodeLimit = LARGE_GRAPH_DEFAULT_LIMIT;
  let showAllNodes = false;
  let minEdgeWeight = 1;
  let hideIsolated = false;
  let centralityMode = 'degree'; // static | degree | eigenvector | betweenness
  let linkWidthMode = 'static'; // static | weight
  let linkWeightScale = 1.5;
  let showLabels = true;
  let isPaused = false;

  let forces = structuredClone(DEFAULT_FORCES);
  let radiusScale = () => STATIC_NODE_RADIUS;
  let colorScale = (g) => PALETTE[Math.abs(Number(g) || 0) % PALETTE.length];

  let hoveredNode = null;
  let selectedNode = null;
  let transform = d3.zoomIdentity;
  let simulation = null;
  let rafPending = false;
  let canvasWidth = 800;
  let canvasHeight = 600;

  container.innerHTML = `
    <div class="workspace-toolbar" id="net-toolbar">
      <div class="toolbar-group">
        <button type="button" class="btn btn-sm mobile-sidebar-btn" id="net-sidebar-toggle">Filters</button>
        <div class="segmented" role="tablist" aria-label="Network type" id="net-type-tabs">
          <button type="button" data-net-type="author" id="net-tab-author">Author</button>
          <button type="button" data-net-type="work" id="net-tab-work">Paper</button>
          <button type="button" data-net-type="keyword" id="net-tab-keyword">Keyword</button>
          <button type="button" data-net-type="citation" id="net-tab-citation">Citation</button>
        </div>

        <select class="field-select" id="net-conf" aria-label="Conference filter">
          ${CONFERENCES.map((c) => `<option value="${c.id}">${c.label}</option>`).join('')}
        </select>

        <div class="toolbar-group" style="gap: 6px;">
          <span class="toolbar-label">Period</span>
          <select class="field-select" id="net-year-from" aria-label="Start year"></select>
          <span style="color: var(--ink-muted);">–</span>
          <select class="field-select" id="net-year-to" aria-label="End year"></select>
        </div>
      </div>

      <div class="toolbar-group">
        <div class="preset-chips" id="net-presets" aria-label="Quick year presets"></div>
      </div>
    </div>

    <div class="workspace-body">
      <aside class="workspace-sidebar" id="net-sidebar" aria-label="Network controls">
        <div class="panel-card">
          <div class="panel-title"><span>Find Node</span></div>
          <div class="search-wrap">
            <input type="text" class="field-input" id="net-search-input" placeholder="Search author, paper, keyword..." autocomplete="off">
            <button type="button" class="search-clear" id="net-search-clear" hidden aria-label="Clear search">&times;</button>
            <div class="search-results" id="net-search-results" hidden></div>
          </div>
        </div>

        <div class="panel-card">
          <div class="panel-title">
            <span>Visual Encoding</span>
          </div>
          <div class="control-row">
            <label class="control-header" for="net-centrality">Node Size (Centrality)</label>
            <select class="field-select" id="net-centrality">
              <option value="static">Static (Uniform)</option>
              <option value="degree" selected>Degree Centrality</option>
              <option value="betweenness">Betweenness Centrality</option>
              <option value="eigenvector">Eigenvector Centrality</option>
            </select>
          </div>
          <div class="control-row">
            <label class="control-header" for="net-link-width">Link Width</label>
            <select class="field-select" id="net-link-width">
              <option value="static" selected>Static (Uniform)</option>
              <option value="weight">By Co-occurrence Weight</option>
            </select>
          </div>
          <div class="control-row" id="net-weight-scale-row" hidden>
            <div class="control-header">
              <span>Width Multiplier</span>
              <span class="control-val" id="net-weight-scale-val">1.5x</span>
            </div>
            <input type="range" id="net-weight-scale" min="0.5" max="5" step="0.25" value="1.5">
          </div>
          <div class="control-row" style="margin-top: 6px;">
            <label class="checkbox-row">
              <input type="checkbox" id="net-show-labels" checked>
              <span>Show node labels (zoom-adaptive)</span>
            </label>
          </div>
        </div>

        <div class="panel-card">
          <div class="panel-title">
            <span>Graph Filtering</span>
            <button type="button" class="btn btn-xs" id="net-show-all-btn">Show All</button>
          </div>
          <div class="control-row">
            <div class="control-header">
              <span>Top Nodes by Centrality</span>
              <span class="control-val" id="net-limit-val">450</span>
            </div>
            <input type="range" id="net-limit-slider" min="20" max="1000" step="10" value="450">
          </div>
          <div class="control-row">
            <div class="control-header">
              <span>Min Link Weight</span>
              <span class="control-val" id="net-min-weight-val">1</span>
            </div>
            <input type="range" id="net-min-weight-slider" min="1" max="10" step="1" value="1">
          </div>
          <div class="control-row">
            <label class="checkbox-row">
              <input type="checkbox" id="net-hide-isolated">
              <span>Hide unconnected nodes</span>
            </label>
          </div>
        </div>

        <details class="collapsible-details">
          <summary>Force Physics</summary>
          <div class="collapsible-content">
            <div class="control-row">
              <label class="checkbox-row">
                <input type="checkbox" id="net-charge-enabled" checked>
                <span>Charge Repulsion</span>
              </label>
            </div>
            <div class="control-row">
              <div class="control-header">
                <span>Strength</span>
                <span class="control-val" id="net-charge-strength-val">-65</span>
              </div>
              <input type="range" id="net-charge-strength" min="-250" max="30" step="5" value="-65">
            </div>
            <div class="control-row">
              <div class="control-header">
                <span>Max Distance</span>
                <span class="control-val" id="net-charge-max-val">800</span>
              </div>
              <input type="range" id="net-charge-max" min="50" max="2000" step="50" value="800">
            </div>

            <div class="control-row" style="margin-top: 12px; padding-top: 10px; border-top: 1px solid var(--border-hairline);">
              <label class="checkbox-row">
                <input type="checkbox" id="net-collide-enabled" checked>
                <span>Collision / No Overlap</span>
              </label>
            </div>
            <div class="control-row">
              <div class="control-header">
                <span>Padding Radius</span>
                <span class="control-val" id="net-collide-radius-val">6</span>
              </div>
              <input type="range" id="net-collide-radius" min="0" max="40" step="1" value="6">
            </div>

            <div class="control-row" style="margin-top: 12px; padding-top: 10px; border-top: 1px solid var(--border-hairline);">
              <div class="control-header">
                <span>Edge Distance</span>
                <span class="control-val" id="net-link-dist-val">70</span>
              </div>
              <input type="range" id="net-link-dist" min="20" max="300" step="5" value="70">
            </div>
            <div class="control-row" style="margin-top: 10px;">
              <button type="button" class="btn btn-xs" id="net-reset-physics" style="width: 100%;">Reset Physics Defaults</button>
            </div>
          </div>
        </details>

        <div class="panel-card">
          <div class="panel-title"><span>Export</span></div>
          <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 8px;">
            <button type="button" class="btn btn-sm" id="net-export-svg">Download SVG</button>
            <button type="button" class="btn btn-sm" id="net-export-png">Download PNG</button>
          </div>
        </div>
      </aside>

      <div class="canvas-stage" id="net-stage">
        <canvas class="network-canvas" id="net-canvas"></canvas>

        <div class="stage-hud-top">
          <div class="hud-pill" id="net-stats-pill">
            <span>Loading network...</span>
          </div>
          <div class="stage-hud-actions">
            <button type="button" class="btn btn-sm" id="net-pause-btn">Pause</button>
            <button type="button" class="btn btn-sm" id="net-fit-btn">Fit View</button>
          </div>
        </div>

        <div class="graph-tooltip" id="net-tooltip" hidden></div>

        <div class="inspector-card" id="net-inspector" hidden>
          <div class="inspector-header">
            <div style="min-width: 0;">
              <h3 class="inspector-title" id="ins-name"></h3>
              <div class="inspector-sub" id="ins-sub"></div>
            </div>
            <button type="button" class="btn btn-xs btn-icon" id="ins-close" aria-label="Close inspector">&times;</button>
          </div>
          <div class="inspector-body">
            <div class="metric-grid">
              <div class="metric-box">
                <div class="metric-box-label">Degree</div>
                <div class="metric-box-val" id="ins-degree">-</div>
              </div>
              <div class="metric-box">
                <div class="metric-box-label">Betweenness</div>
                <div class="metric-box-val" id="ins-betweenness">-</div>
              </div>
              <div class="metric-box">
                <div class="metric-box-label">Eigenvector</div>
                <div class="metric-box-val" id="ins-eigenvector">-</div>
              </div>
            </div>

            <div id="ins-meta-extra" hidden style="font-size:12px; color:var(--ink-secondary); line-height:1.5; display:flex; flex-direction:column; gap:6px;"></div>

            <div style="display:flex; gap:6px;">
              <a class="btn btn-primary btn-sm" id="ins-external-link" target="_blank" rel="noopener noreferrer" style="flex:1;">
                Search on CumInCAD &#8599;
              </a>
              <a class="btn btn-sm" id="ins-doi-link" target="_blank" rel="noopener noreferrer" hidden>
                DOI &#8599;
              </a>
            </div>

            <div>
              <div class="panel-title" style="margin-bottom: 6px;">
                <span>Connected Neighbors</span>
                <span class="control-val" id="ins-neighbor-count">0</span>
              </div>
              <div class="neighbor-list" id="ins-neighbors"></div>
            </div>
          </div>
        </div>

        <div class="loading-overlay" id="net-loading" hidden>
          <div class="spinner"></div>
          <span id="net-loading-text">Loading network graph...</span>
        </div>
      </div>
    </div>
  `;

  // Element references
  const els = {
    sidebar: container.querySelector('#net-sidebar'),
    sidebarToggle: container.querySelector('#net-sidebar-toggle'),
    conf: container.querySelector('#net-conf'),
    yearFrom: container.querySelector('#net-year-from'),
    yearTo: container.querySelector('#net-year-to'),
    presets: container.querySelector('#net-presets'),
    searchInput: container.querySelector('#net-search-input'),
    searchClear: container.querySelector('#net-search-clear'),
    searchResults: container.querySelector('#net-search-results'),
    centrality: container.querySelector('#net-centrality'),
    linkWidth: container.querySelector('#net-link-width'),
    weightScaleRow: container.querySelector('#net-weight-scale-row'),
    weightScale: container.querySelector('#net-weight-scale'),
    weightScaleVal: container.querySelector('#net-weight-scale-val'),
    showLabels: container.querySelector('#net-show-labels'),
    limitSlider: container.querySelector('#net-limit-slider'),
    limitVal: container.querySelector('#net-limit-val'),
    showAllBtn: container.querySelector('#net-show-all-btn'),
    minWeightSlider: container.querySelector('#net-min-weight-slider'),
    minWeightVal: container.querySelector('#net-min-weight-val'),
    hideIsolated: container.querySelector('#net-hide-isolated'),
    chargeEnabled: container.querySelector('#net-charge-enabled'),
    chargeStrength: container.querySelector('#net-charge-strength'),
    chargeStrengthVal: container.querySelector('#net-charge-strength-val'),
    chargeMax: container.querySelector('#net-charge-max'),
    chargeMaxVal: container.querySelector('#net-charge-max-val'),
    collideEnabled: container.querySelector('#net-collide-enabled'),
    collideRadius: container.querySelector('#net-collide-radius'),
    collideRadiusVal: container.querySelector('#net-collide-radius-val'),
    linkDist: container.querySelector('#net-link-dist'),
    linkDistVal: container.querySelector('#net-link-dist-val'),
    resetPhysics: container.querySelector('#net-reset-physics'),
    exportSvg: container.querySelector('#net-export-svg'),
    exportPng: container.querySelector('#net-export-png'),
    stage: container.querySelector('#net-stage'),
    canvas: container.querySelector('#net-canvas'),
    statsPill: container.querySelector('#net-stats-pill'),
    pauseBtn: container.querySelector('#net-pause-btn'),
    fitBtn: container.querySelector('#net-fit-btn'),
    tooltip: container.querySelector('#net-tooltip'),
    inspector: container.querySelector('#net-inspector'),
    insName: container.querySelector('#ins-name'),
    insSub: container.querySelector('#ins-sub'),
    insClose: container.querySelector('#ins-close'),
    insDegree: container.querySelector('#ins-degree'),
    insBetweenness: container.querySelector('#ins-betweenness'),
    insEigenvector: container.querySelector('#ins-eigenvector'),
    insMetaExtra: container.querySelector('#ins-meta-extra'),
    insExternalLink: container.querySelector('#ins-external-link'),
    insDoiLink: container.querySelector('#ins-doi-link'),
    insNeighborCount: container.querySelector('#ins-neighbor-count'),
    insNeighbors: container.querySelector('#ins-neighbors'),
    loading: container.querySelector('#net-loading'),
    loadingText: container.querySelector('#net-loading-text'),
  };

  const ctx = els.canvas.getContext('2d');

  // Zoom behavior
  const zoomBehavior = d3.zoom()
    .scaleExtent([0.08, 12])
    .on('zoom', (event) => {
      transform = event.transform;
      scheduleRender();
    });

  const canvasSelection = d3.select(els.canvas);
  canvasSelection.call(zoomBehavior);

  function resizeCanvas() {
    const rect = els.stage.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    canvasWidth = rect.width;
    canvasHeight = rect.height;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    els.canvas.width = Math.round(canvasWidth * dpr);
    els.canvas.height = Math.round(canvasHeight * dpr);
    els.canvas.style.width = `${canvasWidth}px`;
    els.canvas.style.height = `${canvasHeight}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (simulation) {
      simulation.force('center', d3.forceCenter(canvasWidth / 2, canvasHeight / 2));
    }
    scheduleRender();
  }

  const resizeObserver = new ResizeObserver(() => resizeCanvas());
  resizeObserver.observe(els.stage);

  function populateYearControls() {
    const cfg = NETWORK_CONFIG[currentType];
    const isLive = currentFrom >= PIPELINE_RANGE.minYear;
    els.conf.value = currentConf;
    els.conf.disabled = !isLive;
    els.conf.title = isLive ? 'Select conference (2023–2026 Live Pipeline)' : '1996–2022 archive contains CAADRIA only';

    els.yearFrom.innerHTML = '';
    els.yearTo.innerHTML = '';

    for (let y = cfg.minYear; y <= cfg.maxYear; y++) {
      const optF = document.createElement('option');
      optF.value = String(y);
      optF.textContent = y >= PIPELINE_RANGE.minYear ? `${y} (Live)` : String(y);
      if (y === currentFrom) optF.selected = true;
      els.yearFrom.appendChild(optF);
    }

    const toUpper = isLive ? cfg.maxYear : cfg.archiveMaxYear;
    for (let y = currentFrom; y <= toUpper; y++) {
      const optT = document.createElement('option');
      optT.value = String(y);
      optT.textContent = String(y);
      if (y === currentTo) optT.selected = true;
      els.yearTo.appendChild(optT);
    }

    // Active tab
    container.querySelectorAll('#net-type-tabs button').forEach((b) => {
      b.classList.toggle('is-active', b.dataset.netType === currentType);
    });

    // Presets
    els.presets.innerHTML = '';
    const renderPreset = ([a, b], isSlice, badge) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `chip${isSlice ? ' is-slice' : ''}${a === currentFrom && b === currentTo ? ' is-active' : ''}`;
      btn.textContent = badge ? `${a === b ? a : `${a}–${b}`} · ${badge}` : (a === b ? String(a) : `${a}–${b}`);
      btn.title = badge ? 'Multi-Conference Live Pipeline (2023–2026)' : 'Historical CAADRIA Archive';
      btn.addEventListener('click', () => {
        onRouteChange({ type: currentType, conf: currentConf, from: a, to: b });
      });
      els.presets.appendChild(btn);
    };

    (cfg.pipelinePresets || []).forEach((p, idx) => renderPreset(p, true, idx === 0 ? 'Live' : ''));
    cfg.cumulativePresets.forEach((p) => renderPreset(p, false, ''));
    cfg.slicePresets.forEach((p) => {
      if (cfg.cumulativePresets.some((c) => c[0] === p[0] && c[1] === p[1])) return;
      renderPreset(p, false, '');
    });
  }

  function updateRadiusScale() {
    if (centralityMode === 'static' || visibleNodes.length === 0) {
      radiusScale = () => STATIC_NODE_RADIUS;
      return;
    }
    const vals = visibleNodes.map((n) => Number(n[centralityMode]) || 0);
    const minV = d3.min(vals) ?? 0;
    const maxV = d3.max(vals) ?? 0;
    if (maxV <= minV) {
      radiusScale = () => STATIC_NODE_RADIUS;
      return;
    }
    const scale = d3.scaleSqrt().domain([minV, maxV]).range([4, 21]);
    radiusScale = (node) => scale(Number(node[centralityMode]) || 0);
  }

  function getNodeRadius(node) {
    return radiusScale(node);
  }

  function getLinkStrokeWidth(link) {
    if (linkWidthMode === 'static') return 0.9;
    return Math.min(9, Math.max(0.7, Math.sqrt(link.weight || 1) * linkWeightScale));
  }

  function buildFilteredGraph({ preservePositions = false } = {}) {
    if (!rawGraph) return;

    const prevPos = new Map();
    if (preservePositions) {
      visibleNodes.forEach((n) => {
        if (Number.isFinite(n.x) && Number.isFinite(n.y)) {
          prevPos.set(n.id, { x: n.x, y: n.y, vx: n.vx || 0, vy: n.vy || 0 });
        }
      });
    }

    const sortKey = centralityMode === 'static' ? 'degree' : centralityMode;
    const totalNodes = rawGraph.nodes.length;
    const effectiveLimit = showAllNodes ? totalNodes : Math.min(nodeLimit, totalNodes);

    // Clone & sort by active centrality metric
    const sorted = rawGraph.nodes
      .map((n) => {
        const clone = { ...n };
        const p = prevPos.get(n.id);
        if (p) Object.assign(clone, p);
        return clone;
      })
      .sort((a, b) => (b[sortKey] || 0) - (a[sortKey] || 0));

    let keptNodes = sorted.slice(0, effectiveLimit);
    const keptIds = new Set(keptNodes.map((n) => n.id));

    let keptLinks = rawGraph.links
      .filter((l) => (l.weight || 1) >= minEdgeWeight && keptIds.has(l.source) && keptIds.has(l.target))
      .map((l) => ({ source: l.source, target: l.target, weight: l.weight || 1, kind: l.kind }));

    if (hideIsolated) {
      const connectedIds = new Set();
      keptLinks.forEach((l) => {
        connectedIds.add(l.source);
        connectedIds.add(l.target);
      });
      keptNodes = keptNodes.filter((n) => connectedIds.has(n.id));
    }

    visibleNodes = keptNodes;
    visibleLinks = keptLinks;

    // Build node map & adjacency list
    const nodeById = new Map(visibleNodes.map((n) => [n.id, n]));
    adjacency = new Map(visibleNodes.map((n) => [n.id, []]));
    visibleLinks.forEach((l) => {
      const s = nodeById.get(l.source);
      const t = nodeById.get(l.target);
      if (s && t) {
        adjacency.get(s.id).push({ node: t, weight: l.weight });
        adjacency.get(t.id).push({ node: s, weight: l.weight });
      }
    });
    adjacency.forEach((list) => list.sort((a, b) => b.weight - a.weight));

    // Preserve selection if still visible
    if (selectedNode) {
      selectedNode = nodeById.get(selectedNode.id) || null;
      renderInspector();
    }
    hoveredNode = null;

    updateRadiusScale();
    updateStatsPill();
    startSimulation(!preservePositions);
  }

  function updateStatsPill() {
    if (!rawGraph) return;
    const cfg = NETWORK_CONFIG[currentType];
    const totalN = rawGraph.nodes.length;
    const totalL = rawGraph.links.length;
    const isFiltered = visibleNodes.length < totalN || visibleLinks.length < totalL;
    els.statsPill.innerHTML = `
      <span>${cfg.shortLabel} <strong>${currentFrom}–${currentTo}</strong></span>
      <span>Nodes: <strong>${visibleNodes.length.toLocaleString()}</strong>${isFiltered ? ` / ${totalN.toLocaleString()}` : ''}</span>
      <span>Links: <strong>${visibleLinks.length.toLocaleString()}</strong></span>
    `;
  }

  function applyForcesToSimulation() {
    if (!simulation) return;
    simulation
      .force('center', d3.forceCenter(canvasWidth / 2, canvasHeight / 2))
      .force(
        'charge',
        d3.forceManyBody()
          .strength(forces.charge.enabled ? forces.charge.strength : 0)
          .distanceMin(forces.charge.distanceMin)
          .distanceMax(forces.charge.distanceMax)
      )
      .force(
        'collide',
        forces.collide.enabled
          ? d3.forceCollide()
              .radius((d) => getNodeRadius(d) + forces.collide.radius)
              .strength(forces.collide.strength)
              .iterations(forces.collide.iterations)
          : null
      )
      .force(
        'link',
        d3.forceLink(visibleLinks)
          .id((d) => d.id)
          .distance(forces.link.distance)
          .iterations(forces.link.iterations)
      );
  }

  function startSimulation(runWarmup = true) {
    if (simulation) simulation.stop();

    simulation = d3.forceSimulation(visibleNodes)
      .velocityDecay(0.42)
      .alphaDecay(visibleNodes.length > 800 ? 0.045 : 0.028);

    applyForcesToSimulation();

    if (runWarmup && visibleNodes.length > 0) {
      const warmupTicks = visibleNodes.length > 1500 ? 50 : visibleNodes.length > 500 ? 85 : 120;
      simulation.stop();
      const t0 = performance.now();
      for (let i = 0; i < warmupTicks; i++) {
        simulation.tick();
        if (performance.now() - t0 > 220) break;
      }
      fitToView(false);
    }

    simulation.on('tick', () => {
      scheduleRender();
    });

    if (isPaused) {
      simulation.stop();
      scheduleRender();
    } else {
      simulation.alpha(runWarmup ? 0.35 : 0.6).restart();
    }
  }

  function fitToView(animate = true) {
    if (!visibleNodes.length || !canvasWidth || !canvasHeight) return;
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const n of visibleNodes) {
      if (!Number.isFinite(n.x) || !Number.isFinite(n.y)) continue;
      if (n.x < minX) minX = n.x;
      if (n.x > maxX) maxX = n.x;
      if (n.y < minY) minY = n.y;
      if (n.y > maxY) maxY = n.y;
    }
    if (!Number.isFinite(minX)) return;

    const pad = 64;
    const dx = Math.max(1, maxX - minX);
    const dy = Math.max(1, maxY - minY);
    const scale = Math.max(0.12, Math.min(2.4, Math.min((canvasWidth - pad * 2) / dx, (canvasHeight - pad * 2) / dy)));
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    const targetTransform = d3.zoomIdentity
      .translate(canvasWidth / 2 - cx * scale, canvasHeight / 2 - cy * scale)
      .scale(scale);

    if (animate) {
      canvasSelection.transition().duration(420).call(zoomBehavior.transform, targetTransform);
    } else {
      canvasSelection.call(zoomBehavior.transform, targetTransform);
    }
  }

  function focusOnNode(node) {
    if (!node || !Number.isFinite(node.x) || !Number.isFinite(node.y)) return;
    const targetScale = Math.max(transform.k, 1.8);
    const targetTransform = d3.zoomIdentity
      .translate(canvasWidth / 2 - node.x * targetScale, canvasHeight / 2 - node.y * targetScale)
      .scale(targetScale);
    canvasSelection.transition().duration(450).call(zoomBehavior.transform, targetTransform);
  }

  function scheduleRender() {
    if (rafPending) return;
    rafPending = true;
    requestAnimationFrame(() => {
      rafPending = false;
      renderCanvas();
    });
  }

  function renderCanvas() {
    ctx.save();
    ctx.clearRect(0, 0, canvasWidth, canvasHeight);

    ctx.translate(transform.x, transform.y);
    ctx.scale(transform.k, transform.k);

    const activeFocus = hoveredNode || selectedNode;
    let focusSet = null;
    if (activeFocus) {
      focusSet = new Set([activeFocus.id]);
      const nbrs = adjacency.get(activeFocus.id) || [];
      for (const item of nbrs) focusSet.add(item.node.id);
    }

    // 1. Draw Links
    ctx.lineCap = 'round';
    for (let i = 0; i < visibleLinks.length; i++) {
      const l = visibleLinks[i];
      const s = l.source;
      const t = l.target;
      if (!s || !t || !Number.isFinite(s.x) || !Number.isFinite(t.x)) continue;

      const isHighlighted = activeFocus && (s.id === activeFocus.id || t.id === activeFocus.id);
      const isDirectCite = l.kind === 'direct';
      if (activeFocus && !isHighlighted) {
        ctx.strokeStyle = 'rgba(160, 158, 150, 0.1)';
        ctx.lineWidth = 0.6 / Math.sqrt(transform.k);
      } else if (isHighlighted) {
        ctx.strokeStyle = isDirectCite ? 'rgba(194, 65, 12, 0.85)' : 'rgba(15, 118, 110, 0.65)';
        ctx.lineWidth = Math.max(1.3, getLinkStrokeWidth(l)) / Math.sqrt(Math.max(0.6, transform.k));
      } else if (isDirectCite) {
        ctx.strokeStyle = 'rgba(194, 65, 12, 0.62)';
        ctx.lineWidth = Math.max(1.4, getLinkStrokeWidth(l)) / Math.sqrt(Math.max(0.7, transform.k));
      } else {
        ctx.strokeStyle = 'rgba(130, 134, 142, 0.34)';
        ctx.lineWidth = getLinkStrokeWidth(l) / Math.sqrt(Math.max(0.7, transform.k));
      }

      ctx.beginPath();
      ctx.moveTo(s.x, s.y);
      ctx.lineTo(t.x, t.y);
      ctx.stroke();
    }

    // 2. Draw Nodes
    for (let i = 0; i < visibleNodes.length; i++) {
      const n = visibleNodes[i];
      if (!Number.isFinite(n.x) || !Number.isFinite(n.y)) continue;

      const r = getNodeRadius(n);
      const isFocused = !focusSet || focusSet.has(n.id);
      const isPrimary = activeFocus && n.id === activeFocus.id;

      ctx.globalAlpha = isFocused ? 1 : 0.14;
      ctx.beginPath();
      ctx.arc(n.x, n.y, r, 0, Math.PI * 2);
      ctx.fillStyle = colorScale(n.group);
      ctx.fill();

      ctx.lineWidth = (isPrimary ? 2.4 : 0.9) / Math.sqrt(Math.max(0.5, transform.k));
      ctx.strokeStyle = isPrimary ? '#181a1f' : '#ffffff';
      ctx.stroke();
    }

    // 3. Draw Labels (Zoom-adaptive LOD to stay legible)
    if (showLabels) {
      ctx.globalAlpha = 1;
      const fontSize = Math.max(8, Math.min(13, 11 / Math.sqrt(transform.k)));
      ctx.font = `500 ${fontSize}px Inter, -apple-system, sans-serif`;
      ctx.textBaseline = 'middle';

      // Determine how many top-ranked labels to show based on zoom level
      const labelQuota = transform.k >= 2.2
        ? visibleNodes.length
        : transform.k >= 1.3
          ? Math.min(visibleNodes.length, 160)
          : transform.k >= 0.75
            ? Math.min(visibleNodes.length, 65)
            : Math.min(visibleNodes.length, 28);

      for (let i = 0; i < visibleNodes.length; i++) {
        const n = visibleNodes[i];
        if (!Number.isFinite(n.x) || !Number.isFinite(n.y)) continue;

        const inFocus = focusSet && focusSet.has(n.id);
        if (focusSet && !inFocus) continue;
        if (!focusSet && i >= labelQuota) continue;

        const r = getNodeRadius(n);
        const lx = n.x + r + 3.5 / Math.sqrt(Math.max(0.5, transform.k));
        const ly = n.y;
        const isPrimary = activeFocus && n.id === activeFocus.id;

        ctx.font = `${isPrimary ? '700' : '500'} ${fontSize}px Inter, -apple-system, sans-serif`;
        ctx.lineWidth = 3 / Math.sqrt(Math.max(0.5, transform.k));
        ctx.strokeStyle = 'rgba(250, 249, 245, 0.9)';
        ctx.strokeText(n.name, lx, ly);
        ctx.fillStyle = isPrimary ? '#0f766e' : '#181a1f';
        ctx.fillText(n.name, lx, ly);
      }
    }

    ctx.restore();
  }

  function findNodeAtScreen(sx, sy) {
    const gx = (sx - transform.x) / transform.k;
    const gy = (sy - transform.y) / transform.k;
    const hitPad = 5 / transform.k;
    let best = null;
    let bestDistSq = Infinity;

    for (let i = visibleNodes.length - 1; i >= 0; i--) {
      const n = visibleNodes[i];
      if (!Number.isFinite(n.x) || !Number.isFinite(n.y)) continue;
      const r = getNodeRadius(n) + hitPad;
      const dx = gx - n.x;
      const dy = gy - n.y;
      const d2 = dx * dx + dy * dy;
      if (d2 <= r * r && d2 < bestDistSq) {
        best = n;
        bestDistSq = d2;
      }
    }
    return best;
  }

  // Pointer drag vs click detection on canvas
  let dragMoved = false;
  canvasSelection.call(
    d3.drag()
      .subject((event) => {
        const [sx, sy] = d3.pointer(event, els.canvas);
        return findNodeAtScreen(sx, sy);
      })
      .on('start', (event) => {
        dragMoved = false;
        if (!event.active && simulation && !isPaused) simulation.alphaTarget(0.25).restart();
        event.subject.fx = event.subject.x;
        event.subject.fy = event.subject.y;
      })
      .on('drag', (event) => {
        dragMoved = true;
        const [sx, sy] = d3.pointer(event, els.canvas);
        event.subject.fx = (sx - transform.x) / transform.k;
        event.subject.fy = (sy - transform.y) / transform.k;
        if (isPaused) {
          event.subject.x = event.subject.fx;
          event.subject.y = event.subject.fy;
          scheduleRender();
        }
      })
      .on('end', (event) => {
        if (!event.active && simulation && !isPaused) simulation.alphaTarget(0);
        event.subject.fx = null;
        event.subject.fy = null;
        if (!dragMoved) {
          selectNode(event.subject);
        }
      })
  );

  els.canvas.addEventListener('mousemove', (e) => {
    const rect = els.canvas.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const found = findNodeAtScreen(sx, sy);
    if (found !== hoveredNode) {
      hoveredNode = found;
      els.canvas.style.cursor = found ? 'pointer' : 'grab';
      scheduleRender();
    }
    if (found) {
      els.tooltip.hidden = false;
      els.tooltip.innerHTML = `
        <div class="tt-title">${escapeXml(found.name)}</div>
        <div class="tt-metrics">
          Group #${found.group} · Deg ${formatMetric(found.degree)} · Btw ${formatMetric(found.betweenness)}
        </div>
      `;
      const tipX = Math.min(rect.width - 270, sx + 14);
      const tipY = Math.min(rect.height - 70, sy + 14);
      els.tooltip.style.left = `${Math.max(8, tipX)}px`;
      els.tooltip.style.top = `${Math.max(8, tipY)}px`;
    } else {
      els.tooltip.hidden = true;
    }
  });

  els.canvas.addEventListener('mouseleave', () => {
    hoveredNode = null;
    els.tooltip.hidden = true;
    scheduleRender();
  });

  els.canvas.addEventListener('click', (e) => {
    const rect = els.canvas.getBoundingClientRect();
    const found = findNodeAtScreen(e.clientX - rect.left, e.clientY - rect.top);
    if (!found && selectedNode) {
      selectNode(null);
    }
  });

  function selectNode(node) {
    selectedNode = node;
    renderInspector();
    scheduleRender();
  }

  function renderInspector() {
    if (!selectedNode) {
      els.inspector.hidden = true;
      return;
    }
    const cfg = NETWORK_CONFIG[currentType];
    const nbrs = adjacency.get(selectedNode.id) || [];

    els.inspector.hidden = false;
    els.insName.textContent = selectedNode.title || selectedNode.name;
    const subParts = [`Community #${selectedNode.group}`, `${nbrs.length} links`];
    if (selectedNode.conference) subParts.push(`${selectedNode.conference} ${selectedNode.year || ''}`.trim());
    else if (selectedNode.year) subParts.push(String(selectedNode.year));
    if (selectedNode.papers) subParts.push(`${selectedNode.papers} papers`);
    if (selectedNode.cited_by > 0) subParts.push(`Cited by ${selectedNode.cited_by}`);
    els.insSub.innerHTML = `
      <span class="group-dot" style="background:${colorScale(selectedNode.group)}"></span>
      <span>${escapeXml(subParts.join(' · '))}</span>
    `;
    els.insDegree.textContent = formatMetric(selectedNode.degree);
    els.insBetweenness.textContent = formatMetric(selectedNode.betweenness);
    els.insEigenvector.textContent = formatMetric(selectedNode.eigenvector);

    const extraBlocks = [];
    if (selectedNode.authors?.length) {
      extraBlocks.push(`<div><strong>Authors:</strong> ${escapeXml(selectedNode.authors.join(', '))}</div>`);
    }
    if (selectedNode.conferences?.length) {
      extraBlocks.push(`<div><strong>Conferences:</strong> ${escapeXml(selectedNode.conferences.join(', '))}</div>`);
    }
    if (selectedNode.institutions?.length) {
      extraBlocks.push(`<div><strong>Institutions:</strong> ${escapeXml(selectedNode.institutions.join('; '))}</div>`);
    }
    if (selectedNode.abstract) {
      extraBlocks.push(`<div style="background:var(--bg-surface-subtle);border:1px solid var(--border-hairline);border-radius:6px;padding:7px 9px;font-size:11.5px;">${escapeXml(selectedNode.abstract)}</div>`);
    }
    if (extraBlocks.length > 0) {
      els.insMetaExtra.hidden = false;
      els.insMetaExtra.innerHTML = extraBlocks.join('');
    } else {
      els.insMetaExtra.hidden = true;
      els.insMetaExtra.innerHTML = '';
    }

    els.insExternalLink.href = selectedNode.url || cfg.externalUrl(selectedNode.name);
    els.insExternalLink.textContent = `${cfg.externalLabel} ↗`;
    if (selectedNode.doi) {
      els.insDoiLink.hidden = false;
      els.insDoiLink.href = `https://doi.org/${encodeURIComponent(selectedNode.doi)}`;
    } else {
      els.insDoiLink.hidden = true;
    }
    els.insNeighborCount.textContent = String(nbrs.length);

    els.insNeighbors.innerHTML = '';
    if (nbrs.length === 0) {
      els.insNeighbors.innerHTML = '<div style="font-size:12px;color:var(--ink-muted);padding:4px 0;">No visible edges under current filters.</div>';
      return;
    }

    nbrs.slice(0, 40).forEach(({ node, weight }) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'neighbor-btn';
      btn.innerHTML = `
        <span class="neighbor-name">${escapeXml(node.title || node.name)}</span>
        <span class="neighbor-weight">w=${weight}</span>
      `;
      btn.addEventListener('click', () => {
        selectNode(node);
        focusOnNode(node);
      });
      els.insNeighbors.appendChild(btn);
    });
  }

  // Search autocomplete
  function updateSearchDropdown() {
    const q = els.searchInput.value.trim().toLowerCase();
    els.searchClear.hidden = !q;
    if (!q || !rawGraph) {
      els.searchResults.hidden = true;
      return;
    }
    const visibleById = new Map(visibleNodes.map((n) => [n.id, n]));
    const matches = rawGraph.nodes
      .filter((n) => (n.name && n.name.toLowerCase().includes(q)) || (n.title && n.title.toLowerCase().includes(q)))
      .sort((a, b) => (b.degree || 0) - (a.degree || 0))
      .slice(0, 12);

    if (matches.length === 0) {
      els.searchResults.innerHTML = '<div style="padding:8px 10px;font-size:12px;color:var(--ink-muted);">No matching nodes in this period.</div>';
      els.searchResults.hidden = false;
      return;
    }

    els.searchResults.innerHTML = '';
    matches.forEach((m) => {
      const inView = visibleById.get(m.id);
      const item = document.createElement('button');
      item.type = 'button';
      item.className = 'search-item';
      item.innerHTML = `
        <span class="search-item-name">${escapeXml(m.name)}</span>
        <span class="search-item-meta">${inView ? `deg ${formatMetric(m.degree)}` : 'filtered'}</span>
      `;
      item.addEventListener('click', () => {
        els.searchResults.hidden = true;
        els.searchInput.value = m.name;
        els.searchClear.hidden = false;
        let target = visibleById.get(m.id);
        if (!target) {
          showAllNodes = true;
          minEdgeWeight = 1;
          hideIsolated = false;
          syncFilterControlsUI();
          buildFilteredGraph({ preservePositions: true });
          target = visibleNodes.find((n) => n.id === m.id);
          showToast('Expanded node filter to locate selected node.');
        }
        if (target) {
          selectNode(target);
          focusOnNode(target);
        }
      });
      els.searchResults.appendChild(item);
    });
    els.searchResults.hidden = false;
  }

  function syncFilterControlsUI() {
    const total = rawGraph ? rawGraph.nodes.length : 500;
    const sliderMax = Math.max(20, total);
    els.limitSlider.max = String(sliderMax);
    els.limitSlider.value = String(showAllNodes ? sliderMax : Math.min(nodeLimit, sliderMax));
    els.limitVal.textContent = showAllNodes || nodeLimit >= total ? `All (${total})` : `${nodeLimit} / ${total}`;
    els.showAllBtn.textContent = showAllNodes || nodeLimit >= total ? 'Top 450' : `Show All (${total})`;

    els.minWeightSlider.max = String(Math.max(1, maxGraphWeight));
    els.minWeightSlider.value = String(minEdgeWeight);
    els.minWeightVal.textContent = String(minEdgeWeight);
    els.hideIsolated.checked = hideIsolated;
  }

  function exportSvg() {
    if (!visibleNodes.length) return;
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    visibleNodes.forEach((n) => {
      if (!Number.isFinite(n.x) || !Number.isFinite(n.y)) return;
      const r = getNodeRadius(n);
      minX = Math.min(minX, n.x - r);
      maxX = Math.max(maxX, n.x + r + 120);
      minY = Math.min(minY, n.y - r);
      maxY = Math.max(maxY, n.y + r);
    });
    const pad = 40;
    const vbX = Math.floor(minX - pad);
    const vbY = Math.floor(minY - pad);
    const vbW = Math.ceil(maxX - minX + pad * 2);
    const vbH = Math.ceil(maxY - minY + pad * 2);

    const linkLines = visibleLinks
      .filter((l) => l.source && l.target && Number.isFinite(l.source.x) && Number.isFinite(l.target.x))
      .map((l) => `<line x1="${l.source.x.toFixed(1)}" y1="${l.source.y.toFixed(1)}" x2="${l.target.x.toFixed(1)}" y2="${l.target.y.toFixed(1)}" stroke="#82868e" stroke-opacity="0.38" stroke-width="${getLinkStrokeWidth(l).toFixed(2)}"/>`)
      .join('\n');

    const nodeEls = visibleNodes
      .filter((n) => Number.isFinite(n.x) && Number.isFinite(n.y))
      .map((n) => {
        const r = getNodeRadius(n).toFixed(2);
        const label = showLabels
          ? `<text x="${(n.x + Number(r) + 4).toFixed(1)}" y="${(n.y + 3).toFixed(1)}" font-size="10" fill="#181a1f">${escapeXml(n.name)}</text>`
          : '';
        return `<circle cx="${n.x.toFixed(1)}" cy="${n.y.toFixed(1)}" r="${r}" fill="${colorScale(n.group)}" stroke="#ffffff" stroke-width="0.9"/>${label}`;
      })
      .join('\n');

    const svgStr = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vbX} ${vbY} ${vbW} ${vbH}" font-family="Inter, Arial, sans-serif">
  <rect x="${vbX}" y="${vbY}" width="${vbW}" height="${vbH}" fill="#faf9f5"/>
  <g class="links">${linkLines}</g>
  <g class="nodes">${nodeEls}</g>
</svg>`;

    downloadBlob(
      new Blob([svgStr], { type: 'image/svg+xml;charset=utf-8' }),
      `cadvis-${currentType}-${currentFrom}-${currentTo}.svg`
    );
    showToast('Exported SVG graph.');
  }

  function exportPng() {
    els.canvas.toBlob((blob) => {
      if (!blob) return;
      downloadBlob(blob, `cadvis-${currentType}-${currentFrom}-${currentTo}.png`);
      showToast('Exported PNG snapshot.');
    }, 'image/png');
  }

  // Bind UI Events
  els.sidebarToggle.addEventListener('click', () => {
    els.sidebar.classList.toggle('is-open');
  });

  container.querySelectorAll('#net-type-tabs button').forEach((btn) => {
    btn.addEventListener('click', () => {
      const nextType = btn.dataset.netType;
      const cfg = NETWORK_CONFIG[nextType];
      const [f, t] = clampYearRange(currentFrom, currentTo, cfg.minYear, cfg.maxYear, cfg.archiveMaxYear);
      onRouteChange({ type: nextType, conf: currentConf, from: f, to: t });
    });
  });

  els.conf.addEventListener('change', () => {
    onRouteChange({ type: currentType, conf: els.conf.value, from: currentFrom, to: currentTo });
  });

  els.yearFrom.addEventListener('change', () => {
    const f = Number(els.yearFrom.value);
    const t = Math.max(f, Number(els.yearTo.value));
    onRouteChange({ type: currentType, conf: currentConf, from: f, to: t });
  });

  els.yearTo.addEventListener('change', () => {
    const f = Number(els.yearFrom.value);
    const t = Math.max(f, Number(els.yearTo.value));
    onRouteChange({ type: currentType, conf: currentConf, from: f, to: t });
  });

  els.searchInput.addEventListener('input', updateSearchDropdown);
  els.searchClear.addEventListener('click', () => {
    els.searchInput.value = '';
    els.searchClear.hidden = true;
    els.searchResults.hidden = true;
    selectNode(null);
  });
  document.addEventListener('click', (e) => {
    if (!e.target.closest('.search-wrap')) {
      els.searchResults.hidden = true;
    }
  });

  els.centrality.addEventListener('change', () => {
    centralityMode = els.centrality.value;
    updateRadiusScale();
    applyForcesToSimulation();
    if (simulation && !isPaused) simulation.alpha(0.35).restart();
    scheduleRender();
  });

  els.linkWidth.addEventListener('change', () => {
    linkWidthMode = els.linkWidth.value;
    els.weightScaleRow.hidden = linkWidthMode !== 'weight';
    scheduleRender();
  });

  els.weightScale.addEventListener('input', () => {
    linkWeightScale = Number(els.weightScale.value);
    els.weightScaleVal.textContent = `${linkWeightScale}x`;
    scheduleRender();
  });

  els.showLabels.addEventListener('change', () => {
    showLabels = els.showLabels.checked;
    scheduleRender();
  });

  els.limitSlider.addEventListener('input', () => {
    const val = Number(els.limitSlider.value);
    const total = rawGraph ? rawGraph.nodes.length : val;
    nodeLimit = val;
    showAllNodes = val >= total;
    els.limitVal.textContent = showAllNodes ? `All (${total})` : `${val} / ${total}`;
  });
  els.limitSlider.addEventListener('change', () => {
    syncFilterControlsUI();
    buildFilteredGraph({ preservePositions: true });
  });

  els.showAllBtn.addEventListener('click', () => {
    const total = rawGraph ? rawGraph.nodes.length : LARGE_GRAPH_DEFAULT_LIMIT;
    if (showAllNodes || nodeLimit >= total) {
      showAllNodes = false;
      nodeLimit = Math.min(LARGE_GRAPH_DEFAULT_LIMIT, total);
    } else {
      showAllNodes = true;
      nodeLimit = total;
    }
    syncFilterControlsUI();
    buildFilteredGraph({ preservePositions: true });
  });

  els.minWeightSlider.addEventListener('input', () => {
    minEdgeWeight = Number(els.minWeightSlider.value);
    els.minWeightVal.textContent = String(minEdgeWeight);
  });
  els.minWeightSlider.addEventListener('change', () => {
    buildFilteredGraph({ preservePositions: true });
  });

  els.hideIsolated.addEventListener('change', () => {
    hideIsolated = els.hideIsolated.checked;
    buildFilteredGraph({ preservePositions: true });
  });

  // Physics controls
  const reheatPhysics = () => {
    applyForcesToSimulation();
    if (simulation && !isPaused) simulation.alpha(0.55).restart();
  };

  els.chargeEnabled.addEventListener('change', () => {
    forces.charge.enabled = els.chargeEnabled.checked;
    reheatPhysics();
  });
  els.chargeStrength.addEventListener('input', () => {
    forces.charge.strength = Number(els.chargeStrength.value);
    els.chargeStrengthVal.textContent = String(forces.charge.strength);
    reheatPhysics();
  });
  els.chargeMax.addEventListener('input', () => {
    forces.charge.distanceMax = Number(els.chargeMax.value);
    els.chargeMaxVal.textContent = String(forces.charge.distanceMax);
    reheatPhysics();
  });
  els.collideEnabled.addEventListener('change', () => {
    forces.collide.enabled = els.collideEnabled.checked;
    reheatPhysics();
  });
  els.collideRadius.addEventListener('input', () => {
    forces.collide.radius = Number(els.collideRadius.value);
    els.collideRadiusVal.textContent = String(forces.collide.radius);
    reheatPhysics();
  });
  els.linkDist.addEventListener('input', () => {
    forces.link.distance = Number(els.linkDist.value);
    els.linkDistVal.textContent = String(forces.link.distance);
    reheatPhysics();
  });
  els.resetPhysics.addEventListener('click', () => {
    forces = structuredClone(DEFAULT_FORCES);
    els.chargeEnabled.checked = forces.charge.enabled;
    els.chargeStrength.value = String(forces.charge.strength);
    els.chargeStrengthVal.textContent = String(forces.charge.strength);
    els.chargeMax.value = String(forces.charge.distanceMax);
    els.chargeMaxVal.textContent = String(forces.charge.distanceMax);
    els.collideEnabled.checked = forces.collide.enabled;
    els.collideRadius.value = String(forces.collide.radius);
    els.collideRadiusVal.textContent = String(forces.collide.radius);
    els.linkDist.value = String(forces.link.distance);
    els.linkDistVal.textContent = String(forces.link.distance);
    reheatPhysics();
    showToast('Physics settings reset.');
  });

  els.pauseBtn.addEventListener('click', () => {
    isPaused = !isPaused;
    els.pauseBtn.textContent = isPaused ? 'Resume' : 'Pause';
    if (!simulation) return;
    if (isPaused) {
      simulation.stop();
    } else {
      simulation.alpha(0.3).restart();
    }
  });

  els.fitBtn.addEventListener('click', () => fitToView(true));
  els.insClose.addEventListener('click', () => selectNode(null));
  els.exportSvg.addEventListener('click', exportSvg);
  els.exportPng.addEventListener('click', exportPng);

  async function loadGraph(type, conf, from, to) {
    const seq = ++loadSeq;
    const cfg = NETWORK_CONFIG[type];
    const url = cfg.jsonPath(from, to, conf);

    els.loading.hidden = false;
    const confTag = from >= PIPELINE_RANGE.minYear ? `${conf.toUpperCase()} ` : '';
    els.loadingText.textContent = `Loading ${confTag}${cfg.label} (${from}–${to})...`;

    try {
      let data = cache.get(url);
      if (!data) {
        const res = await fetch(url);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        data = await res.json();
        if (cache.size >= 8) {
          const oldest = cache.keys().next().value;
          cache.delete(oldest);
        }
        cache.set(url, data);
      }

      if (seq !== loadSeq) return; // stale request

      rawGraph = data;
      maxGraphWeight = Math.max(1, d3.max(rawGraph.links, (l) => l.weight || 1) || 1);
      minEdgeWeight = 1;
      selectedNode = null;
      hoveredNode = null;
      els.searchInput.value = '';
      els.searchClear.hidden = true;
      els.searchResults.hidden = true;
      els.inspector.hidden = true;

      if (rawGraph.nodes.length <= LARGE_GRAPH_DEFAULT_LIMIT) {
        showAllNodes = true;
        nodeLimit = rawGraph.nodes.length;
      } else {
        showAllNodes = false;
        nodeLimit = LARGE_GRAPH_DEFAULT_LIMIT;
      }

      syncFilterControlsUI();
      resizeCanvas();
      buildFilteredGraph({ preservePositions: false });
      applyPendingFocus();
    } catch (err) {
      if (seq !== loadSeq) return;
      console.error('Failed to load network graph:', err);
      els.statsPill.innerHTML = `<span style="color:var(--accent-secondary);">Failed to load ${from}–${to} dataset</span>`;
      showToast(`Could not load ${cfg.label} (${from}–${to}).`);
    } finally {
      if (seq === loadSeq) {
        els.loading.hidden = true;
      }
    }
  }

  function applyPendingFocus() {
    if (!pendingFocusName || !rawGraph) return;
    const q = pendingFocusName.toLowerCase();
    pendingFocusName = null;
    let target = visibleNodes.find((n) => n.name && n.name.toLowerCase() === q);
    if (!target) {
      const rawMatch = rawGraph.nodes.find((n) => n.name && n.name.toLowerCase() === q);
      if (rawMatch) {
        showAllNodes = true;
        minEdgeWeight = 1;
        hideIsolated = false;
        syncFilterControlsUI();
        buildFilteredGraph({ preservePositions: true });
        target = visibleNodes.find((n) => n.id === rawMatch.id);
      }
    }
    if (target) {
      els.searchInput.value = target.name;
      els.searchClear.hidden = false;
      selectNode(target);
      focusOnNode(target);
    }
  }

  let lastLoadedKey = '';

  return {
    activate({ type, conf = 'all', from, to, focus }) {
      currentType = type;
      currentConf = conf;
      currentFrom = from;
      currentTo = to;
      if (focus) pendingFocusName = focus;
      populateYearControls();
      requestAnimationFrame(() => resizeCanvas());

      const key = `${type}:${from >= PIPELINE_RANGE.minYear ? conf : 'archive'}:${from}:${to}`;
      if (key !== lastLoadedKey) {
        lastLoadedKey = key;
        loadGraph(type, conf, from, to);
      } else {
        if (simulation && !isPaused) simulation.alpha(0.1).restart();
        applyPendingFocus();
      }
    },
    onDeactivate() {
      if (simulation) simulation.stop();
    },
  };
}
