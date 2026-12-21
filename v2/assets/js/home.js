/**
 * CADVIS v2 — Overview / Home View (Multi-Conference + OpenAlex Enriched)
 */

export function initHomeView(container, navigate) {
  container.innerHTML = `
    <div class="home-container">
      <section class="hero-block">
        <div>
          <p class="hero-kicker">Academic Bibliometrics · CumInCAD 1996–2026</p>
          <h1 class="hero-title">Mapping the Global CAD Research Landscape</h1>
          <p class="hero-subtitle">
            CADVIS combines the historical CAADRIA archive (1996–2022) with an automated multi-conference
            pipeline across <strong>CAADRIA, eCAADe, ACADIA, and SIGraDi (2023–2026)</strong> —
            enriched via Crossref &amp; OpenAlex with abstracts, institutional affiliations, and citation links.
          </p>
          <div class="hero-actions">
            <button type="button" class="btn btn-primary" id="home-cta-domains">
              Domain &amp; Conference Analysis
            </button>
            <button type="button" class="btn" id="home-cta-citations">
              Open Citation Network
            </button>
            <button type="button" class="btn" id="home-cta-network">
              Author Network Explorer
            </button>
          </div>
        </div>

        <div class="hero-stats" aria-label="Dataset summary">
          <div class="stat-tile">
            <div class="stat-value">4</div>
            <div class="stat-label">Sibling Associations (2023–2026)</div>
          </div>
          <div class="stat-tile">
            <div class="stat-value">2,281</div>
            <div class="stat-label">Auto-Fetched Papers (Crossref)</div>
          </div>
          <div class="stat-tile">
            <div class="stat-value">10</div>
            <div class="stat-label">Classified CAAD Research Domains</div>
          </div>
          <div class="stat-tile">
            <div class="stat-value">1996–2026</div>
            <div class="stat-label">31-Year Span (Archive + Live)</div>
          </div>
        </div>
      </section>

      <section class="modules-section">
        <div class="section-heading">
          <h2>Analytical Modules</h2>
          <p>Switch seamlessly between All 4 Conferences, individual sibling conferences, or the 1996–2022 CAADRIA archive.</p>
        </div>

        <div class="module-grid">
          <button type="button" class="module-card" data-nav-view="domains" data-nav-conf="all">
            <div>
              <div class="module-meta-row">
                <span class="module-tag is-warm">Multi-Conference</span>
                <span class="module-years">2023–2026</span>
              </div>
              <h3>Domain &amp; Conference Analysis</h3>
              <p>Compare CAADRIA, eCAADe, ACADIA, and SIGraDi across 10 CAD domains, discover bridge scholars, and read OpenAlex abstracts.</p>
            </div>
            <div class="module-footer">
              <span>Analyze 4 conferences</span>
              <span aria-hidden="true">&rarr;</span>
            </div>
          </button>

          <button type="button" class="module-card" data-nav-view="network" data-nav-type="citation" data-nav-conf="all" data-nav-from="2023" data-nav-to="2026">
            <div>
              <div class="module-meta-row">
                <span class="module-tag is-warm">New · OpenAlex</span>
                <span class="module-years">2023–2026</span>
              </div>
              <h3>Citation &amp; Coupling Network</h3>
              <p>Trace direct citations and bibliographic coupling across 2,281 recent papers with full abstracts, institutions, and DOI links.</p>
            </div>
            <div class="module-footer">
              <span>Explore citations</span>
              <span aria-hidden="true">&rarr;</span>
            </div>
          </button>

          <button type="button" class="module-card" data-nav-view="network" data-nav-type="author" data-nav-conf="all" data-nav-from="2023" data-nav-to="2026">
            <div>
              <div class="module-meta-row">
                <span class="module-tag">Network</span>
                <span class="module-years">1996–2026</span>
              </div>
              <h3>Author Network</h3>
              <p>Examine co-authorship clusters, bridge scholars via Brandes betweenness centrality, and institutional collaborations.</p>
            </div>
            <div class="module-footer">
              <span>Explore co-authors</span>
              <span aria-hidden="true">&rarr;</span>
            </div>
          </button>

          <button type="button" class="module-card" data-nav-view="network" data-nav-type="work" data-nav-conf="all" data-nav-from="2023" data-nav-to="2026">
            <div>
              <div class="module-meta-row">
                <span class="module-tag">Network</span>
                <span class="module-years">1996–2026</span>
              </div>
              <h3>Paper Network</h3>
              <p>Inspect co-author linked papers across CAADRIA, eCAADe, ACADIA, and SIGraDi with abstracts and CumInCAD records.</p>
            </div>
            <div class="module-footer">
              <span>Explore papers</span>
              <span aria-hidden="true">&rarr;</span>
            </div>
          </button>

          <button type="button" class="module-card" data-nav-view="wordcloud" data-nav-conf="all" data-nav-from="2023" data-nav-to="2026">
            <div>
              <div class="module-meta-row">
                <span class="module-tag">Text Analysis</span>
                <span class="module-years">2008–2026</span>
              </div>
              <h3>Keyword Word Cloud</h3>
              <p>Compare dominant CAD concepts per conference or globally with ranked frequency bars and SVG export.</p>
            </div>
            <div class="module-footer">
              <span>Open word cloud</span>
              <span aria-hidden="true">&rarr;</span>
            </div>
          </button>

          <button type="button" class="module-card" data-nav-view="trends" data-nav-metric="betweenness">
            <div>
              <div class="module-meta-row">
                <span class="module-tag">Longitudinal</span>
                <span class="module-years">1996–2022</span>
              </div>
              <h3>Author Trends</h3>
              <p>Compare multi-decade betweenness centrality and cumulative publication trajectories across 64 prolific CAADRIA scholars.</p>
            </div>
            <div class="module-footer">
              <span>Compare trajectories</span>
              <span aria-hidden="true">&rarr;</span>
            </div>
          </button>
        </div>
      </section>

      <footer class="home-footer">
        <span>CADVIS Academic Analysis System · SOFTLAB Yu-Cyuan Fang</span>
        <span>
          Archive (1996–2022) + Crossref DOI 10.52842 &amp; OpenAlex Pipeline (2023–2026) ·
          <a href="../index.html">Open Legacy Version</a>
        </span>
      </footer>
    </div>
  `;

  container.querySelector('#home-cta-domains').addEventListener('click', () => {
    navigate({ view: 'domains', conf: 'all' });
  });
  container.querySelector('#home-cta-citations').addEventListener('click', () => {
    navigate({ view: 'network', type: 'citation', conf: 'all', from: 2023, to: 2026 });
  });
  container.querySelector('#home-cta-network').addEventListener('click', () => {
    navigate({ view: 'network', type: 'author', conf: 'all', from: 2023, to: 2026 });
  });

  container.querySelectorAll('.module-card').forEach((card) => {
    card.addEventListener('click', () => {
      const next = { view: card.dataset.navView };
      if (card.dataset.navType) next.type = card.dataset.navType;
      if (card.dataset.navConf) next.conf = card.dataset.navConf;
      if (card.dataset.navFrom) next.from = Number(card.dataset.navFrom);
      if (card.dataset.navTo) next.to = Number(card.dataset.navTo);
      if (card.dataset.navMetric) next.metric = card.dataset.navMetric;
      navigate(next);
    });
  });
}
