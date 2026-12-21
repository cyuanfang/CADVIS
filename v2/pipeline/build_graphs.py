#!/usr/bin/env python3
"""
CADVIS v2 Pipeline — Multi-Conference Graph Builder, Citation Network & Domain Analyzer

Reads enriched papers from v2/data/cumincad.sqlite (CAADRIA, eCAADe, ACADIA, SIGraDi)
and generates:
- Per-conference AND combined ("all") minified networks:
  - Author Network (co-authorship)
  - Paper Network (shared authors, with titles, abstracts, institutions, DOI & CumInCAD URL)
  - Keyword Network (extracted canonical CAD concepts + OpenAlex keywords)
  - Citation Network (Direct Citations + Bibliographic Coupling via OpenAlex referenced_works!)
- Word Cloud CSVs
- Per-conference domains_summary.json + cross-conference conferences_comparison.json
- manifest.json for automatic discovery by CADVIS v2 frontend

Pure Python standard library only.
"""

from __future__ import annotations

import argparse
import csv
import itertools
import json
import math
import sqlite3
from collections import Counter, defaultdict, deque
from datetime import datetime, timezone
from pathlib import Path

from fetch_crossref import CONFERENCE_PATTERNS, DEFAULT_CONFERENCES
from taxonomy import DOMAIN_RULES, classify_paper


def compute_degree_centrality(n: int, adj: list[dict[int, float]]) -> list[float]:
    if n <= 1:
        return [0.0] * n
    denom = float(n - 1)
    return [len(adj[i]) / denom for i in range(n)]


def compute_betweenness_centrality(n: int, adj: list[dict[int, float]], sample_k: int = 320) -> list[float]:
    """
    Exact Brandes betweenness for n <= sample_k, and deterministic top-degree + stride
    pivots approximation for very large multi-conference graphs (keeps build < 2s per slice).
    """
    cb = [0.0] * n
    if n <= 2:
        return cb

    if n <= sample_k:
        sources = list(range(n))
        scale = 1.0 / ((n - 1) * (n - 2))
    else:
        # Deterministic stratified sample: all top-degree hubs + uniform stride across remaining nodes
        by_deg = sorted(range(n), key=lambda i: (-len(adj[i]), i))
        hub_n = sample_k // 2
        hubs = by_deg[:hub_n]
        rest = by_deg[hub_n:]
        step = max(1, len(rest) // (sample_k - hub_n))
        sampled = rest[::step][: sample_k - hub_n]
        sources = hubs + sampled
        scale = (n / float(len(sources))) / ((n - 1) * (n - 2))

    for s in sources:
        if not adj[s]:
            continue
        stack: list[int] = []
        pred: list[list[int]] = [[] for _ in range(n)]
        sigma = [0.0] * n
        sigma[s] = 1.0
        dist = [-1] * n
        dist[s] = 0
        q: deque[int] = deque([s])

        while q:
            v = q.popleft()
            stack.append(v)
            dv = dist[v]
            for w in adj[v]:
                if dist[w] < 0:
                    q.append(w)
                    dist[w] = dv + 1
                if dist[w] == dv + 1:
                    sigma[w] += sigma[v]
                    pred[w].append(v)

        delta = [0.0] * n
        while stack:
            w = stack.pop()
            sw = sigma[w]
            if sw > 0:
                coeff = (1.0 + delta[w]) / sw
                for v in pred[w]:
                    delta[v] += sigma[v] * coeff
            if w != s:
                cb[w] += delta[w]

    return [v * scale for v in cb]


def compute_eigenvector_centrality(n: int, adj: list[dict[int, float]], max_iter: int = 70, tol: float = 1e-6) -> list[float]:
    if n == 0 or all(len(nb) == 0 for nb in adj):
        return [0.0] * n
    x = [1.0 / math.sqrt(n)] * n
    for _ in range(max_iter):
        x_next = [0.0] * n
        for i in range(n):
            acc = 0.0
            for j, w in adj[i].items():
                acc += w * x[j]
            x_next[i] = acc
        norm = math.sqrt(sum(v * v for v in x_next))
        if norm == 0.0:
            return [0.0] * n
        inv = 1.0 / norm
        x_next = [v * inv for v in x_next]
        if sum(abs(a - b) for a, b in zip(x_next, x)) < n * tol:
            x = x_next
            break
        x = x_next
    return x


def detect_communities(n: int, adj: list[dict[int, float]], max_iter: int = 20) -> list[int]:
    if n == 0:
        return []
    labels = list(range(n))
    order = sorted(range(n), key=lambda i: (-len(adj[i]), i))
    for _ in range(max_iter):
        changed = False
        for u in order:
            if not adj[u]:
                continue
            scores: dict[int, float] = defaultdict(float)
            for v, w in adj[u].items():
                scores[labels[v]] += w
            best_label = min(scores.items(), key=lambda kv: (-kv[1], kv[0]))[0]
            if best_label != labels[u]:
                labels[u] = best_label
                changed = True
        if not changed:
            break
    counts = Counter(labels)
    remap = {old: new_idx for new_idx, (old, _) in enumerate(counts.most_common())}
    return [remap[lb] for lb in labels]


def build_network_json(
    node_names: list[str],
    edge_records: list[dict],
    node_meta: dict[str, dict] | None = None,
) -> dict:
    unique_names = sorted(set(node_names))
    name_to_id = {name: idx for idx, name in enumerate(unique_names)}
    n = len(unique_names)
    adj: list[dict[int, float]] = [{} for _ in range(n)]

    links = []
    for rec in edge_records:
        u_name = rec["source"]
        v_name = rec["target"]
        w = int(rec.get("weight", 1))
        if u_name == v_name or w <= 0:
            continue
        u = name_to_id.get(u_name)
        v = name_to_id.get(v_name)
        if u is None or v is None:
            continue
        adj[u][v] = max(adj[u].get(v, 0.0), float(w))
        adj[v][u] = max(adj[v].get(u, 0.0), float(w))
        link_obj = {"source": u, "target": v, "weight": w}
        if "kind" in rec:
            link_obj["kind"] = rec["kind"]
        links.append(link_obj)

    deg = compute_degree_centrality(n, adj)
    btw = compute_betweenness_centrality(n, adj)
    eig = compute_eigenvector_centrality(n, adj)
    grp = detect_communities(n, adj)

    nodes = []
    for idx, name in enumerate(unique_names):
        entry = {
            "id": idx,
            "name": name,
            "group": grp[idx],
            "degree": round(deg[idx], 5),
            "betweenness": round(btw[idx], 5),
            "eigenvector": round(eig[idx], 5),
        }
        if node_meta and name in node_meta:
            entry.update(node_meta[name])
        nodes.append(entry)

    return {"nodes": nodes, "links": links}


def truncate_abstract(text: str, max_len: int = 340) -> str:
    if not text:
        return ""
    clean = " ".join(text.split())
    if len(clean) <= max_len:
        return clean
    return clean[: max_len - 1].rsplit(" ", 1)[0] + "…"


def load_papers(db_path: Path, conferences: list[str], from_year: int, to_year: int) -> list[dict]:
    conn = sqlite3.connect(db_path)
    placeholders = ",".join("?" for _ in conferences)
    rows = conn.execute(
        f"""
        SELECT doi, cumincad_id, conference, year, title, authors_json, container_title,
               cumincad_url, cited_by_count, abstract, raw_keywords_json,
               openalex_id, referenced_works_json, institutions_json, openalex_topics_json
        FROM papers
        WHERE conference IN ({placeholders}) AND year BETWEEN ? AND ?
        ORDER BY year ASC, conference ASC, cumincad_id ASC
        """,
        (*conferences, from_year, to_year),
    ).fetchall()
    conn.close()

    papers = []
    for r in rows:
        authors = json.loads(r[5] or "[]")
        abstract = r[9] or ""
        raw_kw = json.loads(r[10] or "[]")
        topics = json.loads(r[14] or "[]")
        domains, keywords = classify_paper(r[4], abstract, raw_kw + topics[:2])
        papers.append(
            {
                "doi": r[0],
                "cumincad_id": r[1],
                "conference": r[2],
                "conference_label": CONFERENCE_PATTERNS.get(r[2], {}).get("label", r[2].upper()),
                "year": int(r[3]),
                "title": r[4],
                "authors": authors,
                "container_title": r[6],
                "cumincad_url": r[7],
                "cited_by_count": int(r[8] or 0),
                "abstract": abstract,
                "abstract_snippet": truncate_abstract(abstract),
                "openalex_id": r[11] or "",
                "referenced_works": json.loads(r[12] or "[]"),
                "institutions": json.loads(r[13] or "[]"),
                "domains": domains,
                "primary_domain": domains[0],
                "keywords": keywords,
            }
        )
    return papers


def build_citation_network(subset: list[dict]) -> tuple[dict, dict]:
    """
    Build a combined Citation + Bibliographic Coupling network using OpenAlex referenced_works:
    - Direct citation edge (kind="direct"): paper A directly cites paper B in subset (weight=3)
    - Bibliographic coupling edge (kind="coupling"): paper A and B share >= 2 references (weight=shared_count)
    Keeps all papers involved in at least one direct citation, bibliographic coupling, or cited_by > 0
    (falling back to top papers with refs if sparse).
    """
    oa_to_pid = {p["openalex_id"]: p["cumincad_id"] for p in subset if p["openalex_id"]}
    pid_to_paper = {p["cumincad_id"]: p for p in subset}

    direct_edges: set[tuple[str, str]] = set()
    ref_to_pids: dict[str, list[str]] = defaultdict(list)

    for p in subset:
        src_pid = p["cumincad_id"]
        for ref_oa in set(p["referenced_works"]):
            if ref_oa in oa_to_pid and oa_to_pid[ref_oa] != src_pid:
                direct_edges.add((src_pid, oa_to_pid[ref_oa]))
            ref_to_pids[ref_oa].append(src_pid)

    # Bibliographic coupling counts (ignore ultra-generic refs cited by >80 papers to avoid hairballs)
    coupling_counts: Counter[tuple[str, str]] = Counter()
    for pids in ref_to_pids.values():
        uniq = sorted(set(pids))
        if 2 <= len(uniq) <= 80:
            for p1, p2 in itertools.combinations(uniq, 2):
                coupling_counts[(p1, p2)] += 1

    edge_records: list[dict] = []
    connected_pids: set[str] = set()
    direct_undirected: set[tuple[str, str]] = set()

    for s, t in sorted(direct_edges):
        edge_records.append({"source": s, "target": t, "weight": 3, "kind": "direct"})
        connected_pids.add(s)
        connected_pids.add(t)
        direct_undirected.add((min(s, t), max(s, t)))

    # Add strongest bibliographic coupling links (shared >= 2, cap top 2500 edges for crisp visuals)
    min_shared = 2 if len(subset) > 400 else 1
    coupling_candidates = [
        ((p1, p2), w)
        for (p1, p2), w in coupling_counts.items()
        if w >= min_shared and (p1, p2) not in direct_undirected
    ]
    coupling_candidates.sort(key=lambda kv: (-kv[1], kv[0]))
    for (p1, p2), w in coupling_candidates[:2500]:
        edge_records.append({"source": p1, "target": p2, "weight": w, "kind": "coupling"})
        connected_pids.add(p1)
        connected_pids.add(p2)

    # Include top cited papers even if unconnected so users can inspect high-impact works
    top_cited_pids = [
        p["cumincad_id"]
        for p in sorted(subset, key=lambda x: (-x["cited_by_count"], -len(x["referenced_works"])))[:120]
        if p["cited_by_count"] > 0 or p["referenced_works"]
    ]
    node_pids = sorted(connected_pids | set(top_cited_pids))
    if not node_pids:
        node_pids = [p["cumincad_id"] for p in subset[:100]]

    node_meta = {}
    for pid in node_pids:
        p = pid_to_paper[pid]
        node_meta[pid] = {
            "title": p["title"],
            "year": p["year"],
            "conference": p["conference_label"],
            "doi": p["doi"],
            "url": p["cumincad_url"],
            "domain": p["primary_domain"],
            "cited_by": p["cited_by_count"],
            "ref_count": len(p["referenced_works"]),
            "abstract": p["abstract_snippet"],
            "institutions": p["institutions"][:3],
            "authors": p["authors"][:5],
        }

    graph = build_network_json(node_pids, edge_records, node_meta)
    c_stats = {
        "direct_citations": len(direct_edges),
        "coupling_links": sum(1 for e in edge_records if e.get("kind") == "coupling"),
    }
    return graph, c_stats


def build_slice_artifacts(papers: list[dict], from_y: int, to_y: int, conf_out_dir: Path) -> dict:
    subset = [p for p in papers if from_y <= p["year"] <= to_y]

    # 1. Author Co-authorship Graph
    author_nodes: set[str] = set()
    author_edges: Counter[tuple[str, str]] = Counter()
    author_domains: dict[str, Counter[str]] = defaultdict(Counter)
    author_confs: dict[str, set[str]] = defaultdict(set)
    author_insts: dict[str, Counter[str]] = defaultdict(Counter)
    author_paper_count: Counter[str] = Counter()

    for p in subset:
        unique_a = sorted(set(p["authors"]))
        for a in unique_a:
            author_nodes.add(a)
            author_paper_count[a] += 1
            author_confs[a].add(p["conference_label"])
            for d in p["domains"]:
                author_domains[a][d] += 1
            for inst in p["institutions"][:2]:
                author_insts[a][inst] += 1
        for a1, a2 in itertools.combinations(unique_a, 2):
            author_edges[(a1, a2)] += 1

    author_meta = {
        a: {
            "papers": author_paper_count[a],
            "domain": author_domains[a].most_common(1)[0][0] if author_domains[a] else "generative_param",
            "conferences": sorted(author_confs[a]),
            "institutions": [i for i, _ in author_insts[a].most_common(2)],
        }
        for a in author_nodes
    }
    author_edge_list = [{"source": u, "target": v, "weight": w} for (u, v), w in sorted(author_edges.items())]
    author_graph = build_network_json(list(author_nodes), author_edge_list, author_meta)

    # 2. Paper Network (shared authors)
    work_nodes: list[str] = []
    work_edges: Counter[tuple[str, str]] = Counter()
    work_meta: dict[str, dict] = {}
    author_to_papers: dict[str, list[str]] = defaultdict(list)

    for p in subset:
        pid = p["cumincad_id"]
        work_nodes.append(pid)
        work_meta[pid] = {
            "title": p["title"],
            "year": p["year"],
            "conference": p["conference_label"],
            "doi": p["doi"],
            "url": p["cumincad_url"],
            "domain": p["primary_domain"],
            "cited_by": p["cited_by_count"],
            "abstract": p["abstract_snippet"],
            "institutions": p["institutions"][:3],
            "authors": p["authors"][:5],
        }
        for a in set(p["authors"]):
            author_to_papers[a].append(pid)

    for pids in author_to_papers.values():
        unique_pids = sorted(set(pids))
        for p1, p2 in itertools.combinations(unique_pids, 2):
            work_edges[(p1, p2)] += 1

    work_edge_list = [{"source": u, "target": v, "weight": w} for (u, v), w in sorted(work_edges.items())]
    work_graph = build_network_json(work_nodes, work_edge_list, work_meta)

    # 3. Keyword Co-occurrence Graph + Word Cloud CSV
    kw_freq: Counter[str] = Counter()
    kw_edges: Counter[tuple[str, str]] = Counter()
    kw_mentions: list[str] = []

    for p in subset:
        unique_kw = sorted(set(p["keywords"]))
        for kw in unique_kw:
            kw_freq[kw] += 1
            kw_mentions.append(kw)
        for k1, k2 in itertools.combinations(unique_kw, 2):
            kw_edges[(k1, k2)] += 1

    # Prune one-off long-tail keywords on large slices for crisp visuals & compact JSON
    if len(kw_freq) > 350:
        kept_kw = {k for k, c in kw_freq.most_common(450) if c >= 2}
    else:
        kept_kw = set(kw_freq.keys())

    kw_edge_list = [
        {"source": u, "target": v, "weight": w}
        for (u, v), w in kw_edges.most_common(5000)
        if u in kept_kw and v in kept_kw
    ]
    kw_graph = build_network_json(list(kept_kw), kw_edge_list)

    # 4. Citation + Bibliographic Coupling Network
    citation_graph, c_stats = build_citation_network(subset)

    for sub, prefix, obj in [
        ("Json/Author", "A", author_graph),
        ("Json/Work", "W", work_graph),
        ("Json/Keyword", "K", kw_graph),
        ("Json/Citation", "C", citation_graph),
    ]:
        p_dir = conf_out_dir / sub
        p_dir.mkdir(parents=True, exist_ok=True)
        with (p_dir / f"{prefix}{from_y}{to_y}.json").open("w", encoding="utf-8") as fp:
            json.dump(obj, fp, ensure_ascii=False, separators=(",", ":"))

    csv_dir = conf_out_dir / "Csv" / "Keyword"
    csv_dir.mkdir(parents=True, exist_ok=True)
    with (csv_dir / f"KW{from_y}{to_y}.csv").open("w", encoding="utf-8", newline="") as fp:
        writer = csv.writer(fp)
        writer.writerow(["target"])
        for kw in kw_mentions:
            writer.writerow([kw])

    return {
        "papers": len(subset),
        "author_nodes": len(author_graph["nodes"]),
        "author_links": len(author_graph["links"]),
        "work_nodes": len(work_graph["nodes"]),
        "work_links": len(work_graph["links"]),
        "keyword_nodes": len(kw_graph["nodes"]),
        "keyword_links": len(kw_graph["links"]),
        "citation_nodes": len(citation_graph["nodes"]),
        "citation_links": len(citation_graph["links"]),
        **c_stats,
    }


def build_domain_summary(papers: list[dict], conf_label: str, from_y: int, to_y: int) -> dict:
    years = list(range(from_y, to_y + 1))
    domain_lookup = {r.id: r for r in DOMAIN_RULES}

    domain_yearly: dict[str, Counter[int]] = {r.id: Counter() for r in DOMAIN_RULES}
    domain_authors: dict[str, Counter[str]] = {r.id: Counter() for r in DOMAIN_RULES}
    domain_keywords: dict[str, Counter[str]] = {r.id: Counter() for r in DOMAIN_RULES}
    domain_papers: dict[str, list[dict]] = {r.id: [] for r in DOMAIN_RULES}
    domain_cooccur: Counter[tuple[str, str]] = Counter()

    author_total: Counter[str] = Counter()
    author_domains: dict[str, Counter[str]] = defaultdict(Counter)
    author_years: dict[str, set[int]] = defaultdict(set)
    author_confs: dict[str, set[str]] = defaultdict(set)
    author_coauthors: dict[str, Counter[str]] = defaultdict(Counter)
    inst_counts: Counter[str] = Counter()

    with_abstract = sum(1 for p in papers if p["abstract"])
    with_refs = sum(1 for p in papers if p["referenced_works"])

    for p in papers:
        for inst in p["institutions"]:
            inst_counts[inst] += 1
        for d in p["domains"]:
            domain_yearly[d][p["year"]] += 1
            for a in set(p["authors"]):
                domain_authors[d][a] += 1
            for kw in set(p["keywords"]):
                domain_keywords[d][kw] += 1
            domain_papers[d].append(
                {
                    "id": p["cumincad_id"],
                    "title": p["title"],
                    "year": p["year"],
                    "conference": p["conference_label"],
                    "authors": p["authors"],
                    "doi": p["doi"],
                    "url": p["cumincad_url"],
                    "cited_by": p["cited_by_count"],
                    "abstract": p["abstract_snippet"],
                    "institutions": p["institutions"][:2],
                    "keywords": p["keywords"][:5],
                }
            )

        for d1, d2 in itertools.combinations(sorted(set(p["domains"])), 2):
            domain_cooccur[(d1, d2)] += 1

        unique_a = sorted(set(p["authors"]))
        for a in unique_a:
            author_total[a] += 1
            author_years[a].add(p["year"])
            author_confs[a].add(p["conference_label"])
            for d in p["domains"]:
                author_domains[a][d] += 1
        for a1, a2 in itertools.combinations(unique_a, 2):
            author_coauthors[a1][a2] += 1
            author_coauthors[a2][a1] += 1

    domains_list = []
    for r in DOMAIN_RULES:
        yearly_counts = {str(y): domain_yearly[r.id][y] for y in years}
        total_papers = sum(yearly_counts.values())
        sorted_papers = sorted(
            domain_papers[r.id],
            key=lambda x: (-x["cited_by"], -x["year"], x["title"]),
        )
        domains_list.append(
            {
                "id": r.id,
                "label": r.label,
                "color": r.color,
                "description": r.description,
                "total_papers": total_papers,
                "yearly": yearly_counts,
                "top_authors": [
                    {"name": name, "papers": cnt}
                    for name, cnt in domain_authors[r.id].most_common(20)
                ],
                "top_keywords": [
                    {"name": kw, "count": cnt}
                    for kw, cnt in domain_keywords[r.id].most_common(15)
                ],
                "recent_papers": sorted_papers[:20],
            }
        )

    domains_list.sort(key=lambda d: -d["total_papers"])

    researchers_list = []
    for name, total in author_total.most_common(100):
        dom_dist = [
            {"id": d_id, "label": domain_lookup[d_id].label, "color": domain_lookup[d_id].color, "count": cnt}
            for d_id, cnt in author_domains[name].most_common(5)
        ]
        researchers_list.append(
            {
                "name": name,
                "papers": total,
                "years": sorted(author_years[name]),
                "conferences": sorted(author_confs[name]),
                "primary_domain": dom_dist[0]["id"] if dom_dist else "generative_param",
                "domains": dom_dist,
                "top_coauthors": [
                    {"name": co, "weight": w}
                    for co, w in author_coauthors[name].most_common(8)
                ],
            }
        )

    cooccurrence_links = [
        {"source": d1, "target": d2, "weight": w}
        for (d1, d2), w in sorted(domain_cooccur.items(), key=lambda kv: -kv[1])
    ]

    return {
        "conference": conf_label,
        "source": "Crossref API (DOI 10.52842) + OpenAlex API",
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "from_year": from_y,
        "to_year": to_y,
        "years": years,
        "total_papers": len(papers),
        "total_authors": len(author_total),
        "enrichment": {
            "with_abstract": with_abstract,
            "with_references": with_refs,
            "abstract_pct": round(100.0 * with_abstract / max(1, len(papers)), 1),
            "references_pct": round(100.0 * with_refs / max(1, len(papers)), 1),
        },
        "top_institutions": [{"name": n, "papers": c} for n, c in inst_counts.most_common(15)],
        "domains": domains_list,
        "domain_cooccurrence": cooccurrence_links,
        "top_researchers": researchers_list,
    }


def build_conferences_comparison(all_papers: list[dict], conf_keys: list[str], from_y: int, to_y: int) -> dict:
    """Compare CAADRIA, eCAADe, ACADIA, SIGraDi side-by-side across the 10 CAD domains."""
    by_conf: dict[str, list[dict]] = defaultdict(list)
    for p in all_papers:
        by_conf[p["conference"]].append(p)

    conferences_out = []
    for key in conf_keys:
        c_papers = by_conf.get(key, [])
        dom_counts = Counter()
        for p in c_papers:
            for d in p["domains"]:
                dom_counts[d] += 1
        total = max(1, len(c_papers))
        conferences_out.append(
            {
                "id": key,
                "label": CONFERENCE_PATTERNS[key]["label"],
                "region": CONFERENCE_PATTERNS[key]["region"],
                "total_papers": len(c_papers),
                "domain_counts": {r.id: dom_counts[r.id] for r in DOMAIN_RULES},
                "domain_pct": {r.id: round(100.0 * dom_counts[r.id] / total, 1) for r in DOMAIN_RULES},
            }
        )

    # Identify cross-conference bridge scholars (publishing in >= 2 sibling conferences)
    author_confs: dict[str, Counter[str]] = defaultdict(Counter)
    for p in all_papers:
        for a in set(p["authors"]):
            author_confs[a][p["conference_label"]] += 1

    bridge_authors = [
        {
            "name": a,
            "conferences": sorted(cnt.keys()),
            "conference_count": len(cnt),
            "total_papers": sum(cnt.values()),
            "breakdown": dict(cnt),
        }
        for a, cnt in author_confs.items()
        if len(cnt) >= 2
    ]
    bridge_authors.sort(key=lambda x: (-x["conference_count"], -x["total_papers"], x["name"]))

    return {
        "from_year": from_y,
        "to_year": to_y,
        "total_papers": len(all_papers),
        "domains": [{"id": r.id, "label": r.label, "color": r.color} for r in DOMAIN_RULES],
        "conferences": conferences_out,
        "bridge_authors": bridge_authors[:40],
    }


def run_build(
    db_path: Path,
    out_dir: Path,
    conferences: list[str],
    from_year: int,
    to_year: int,
) -> dict:
    all_papers = load_papers(db_path, conferences, from_year, to_year)
    if not all_papers:
        raise RuntimeError(f"No papers found in {db_path} for {conferences} {from_year}–{to_year}.")

    print(f"[build] Loaded {len(all_papers)} total papers across {conferences} ({from_year}–{to_year})")

    datasets_manifest: dict[str, dict] = {}
    build_targets: list[tuple[str, str, list[dict]]] = [("all", "All Conferences", all_papers)]
    for c in conferences:
        c_papers = [p for p in all_papers if p["conference"] == c]
        if c_papers:
            build_targets.append((c, CONFERENCE_PATTERNS[c]["label"], c_papers))

    for key, label, subset_papers in build_targets:
        conf_dir = out_dir / "conferences" / key
        conf_dir.mkdir(parents=True, exist_ok=True)
        slices_meta = {}
        print(f"\n[build] Target '{key}' ({label}: {len(subset_papers)} papers)")

        for y1 in range(from_year, to_year + 1):
            for y2 in range(y1, to_year + 1):
                stats = build_slice_artifacts(subset_papers, y1, y2, conf_dir)
                slices_meta[f"{y1}-{y2}"] = stats
                if y1 == from_year and y2 == to_year:
                    print(
                        f"  full {y1}-{y2}: {stats['papers']} papers | "
                        f"A({stats['author_nodes']}n/{stats['author_links']}e) "
                        f"W({stats['work_nodes']}n/{stats['work_links']}e) "
                        f"K({stats['keyword_nodes']}n/{stats['keyword_links']}e) "
                        f"C({stats['citation_nodes']}n/{stats['citation_links']}e, direct={stats['direct_citations']})"
                    )

        dom_summary = build_domain_summary(subset_papers, label, from_year, to_year)
        with (conf_dir / "domains_summary.json").open("w", encoding="utf-8") as fp:
            json.dump(dom_summary, fp, ensure_ascii=False, separators=(",", ":"))

        per_year = {str(y): sum(1 for p in subset_papers if p["year"] == y) for y in range(from_year, to_year + 1)}
        datasets_manifest[key] = {
            "id": key,
            "label": label,
            "region": "Global (4 Associations)" if key == "all" else CONFERENCE_PATTERNS[key]["region"],
            "total_papers": len(subset_papers),
            "per_year_papers": per_year,
            "enrichment": dom_summary["enrichment"],
            "paths": {
                "author": f"./data/conferences/{key}/Json/Author/A{{from}}{{to}}.json",
                "work": f"./data/conferences/{key}/Json/Work/W{{from}}{{to}}.json",
                "keyword": f"./data/conferences/{key}/Json/Keyword/K{{from}}{{to}}.json",
                "citation": f"./data/conferences/{key}/Json/Citation/C{{from}}{{to}}.json",
                "wordcloud": f"./data/conferences/{key}/Csv/Keyword/KW{{from}}{{to}}.csv",
                "domains_summary": f"./data/conferences/{key}/domains_summary.json",
            },
            "slices": slices_meta,
        }

    comparison = build_conferences_comparison(all_papers, conferences, from_year, to_year)
    with (out_dir / "conferences_comparison.json").open("w", encoding="utf-8") as fp:
        json.dump(comparison, fp, ensure_ascii=False, separators=(",", ":"))

    manifest = {
        "schema_version": 2,
        "source": "Crossref REST API (DOI 10.52842) + OpenAlex REST API",
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "from_year": from_year,
        "to_year": to_year,
        "total_papers": len(all_papers),
        "default_conference": "all",
        "conferences_order": ["all", *[c for c in conferences if c in datasets_manifest]],
        "comparison_path": "./data/conferences_comparison.json",
        "datasets": datasets_manifest,
    }
    with (out_dir / "manifest.json").open("w", encoding="utf-8") as fp:
        json.dump(manifest, fp, ensure_ascii=False, indent=2)

    print(f"\n[done] Built {len(datasets_manifest)} conference datasets + conferences_comparison.json in {out_dir}")
    return manifest


def main() -> None:
    parser = argparse.ArgumentParser(description="Build multi-conference CADVIS v2 graphs, citations, and domain summaries.")
    parser.add_argument("--conferences", default=",".join(DEFAULT_CONFERENCES))
    parser.add_argument("--from-year", type=int, default=2023)
    parser.add_argument("--to-year", type=int, default=2026)
    parser.add_argument("--db", type=Path, default=Path(__file__).resolve().parent.parent / "data" / "cumincad.sqlite")
    parser.add_argument("--out-dir", type=Path, default=Path(__file__).resolve().parent.parent / "data")
    args = parser.parse_args()

    confs = [c.strip().lower() for c in args.conferences.split(",") if c.strip()]
    run_build(args.db, args.out_dir, confs, args.from_year, args.to_year)


if __name__ == "__main__":
    main()
