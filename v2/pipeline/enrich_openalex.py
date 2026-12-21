#!/usr/bin/env python3
"""
CADVIS v2 Pipeline — OpenAlex Enrichment Module (Abstracts, Citations, Institutions & Keywords)

Enriches papers stored in v2/data/cumincad.sqlite using OpenAlex REST API:
- Reconstructs plain-text abstracts from abstract_inverted_index
- Collects OpenAlex Work IDs & referenced_works for Direct Citation + Bibliographic Coupling graphs
- Collects global cited_by_count, author institutions, topics, and OpenAlex keywords

Supports two modes automatically:
1. Batch mode (50 DOIs/request): when OPENALEX_API_KEY env var or --api-key is set.
2. Free single-work mode (no API key required): polite concurrent requests to
   https://api.openalex.org/works/https://doi.org/{doi}?mailto=...
   with incremental caching so already-enriched papers are never re-fetched.

Uses Python standard library only.
"""

from __future__ import annotations

import argparse
import concurrent.futures
import json
import os
import sqlite3
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

from fetch_crossref import init_db

DEFAULT_MAILTO = "cadvis-research@example.org"
DEFAULT_USER_AGENT = "CADVIS-Pipeline/2.1 (Academic Bibliometrics; https://github.com/cyuanfang/CADVIS)"


def reconstruct_abstract(inverted_index: dict | None) -> str:
    """Convert OpenAlex abstract_inverted_index into readable plain text."""
    if not inverted_index or not isinstance(inverted_index, dict):
        return ""
    pairs: list[tuple[int, str]] = []
    for word, positions in inverted_index.items():
        if not isinstance(positions, list):
            continue
        for pos in positions:
            if isinstance(pos, int):
                pairs.append((pos, word))
    if not pairs:
        return ""
    pairs.sort(key=lambda x: x[0])
    return " ".join(w for _, w in pairs).strip()


def normalize_openalex_work(w: dict) -> dict:
    oa_id = (w.get("id") or "").replace("https://openalex.org/", "").strip()
    abstract = reconstruct_abstract(w.get("abstract_inverted_index"))
    cited_by = int(w.get("cited_by_count") or 0)
    refs = [
        r.replace("https://openalex.org/", "").strip()
        for r in (w.get("referenced_works") or [])
        if isinstance(r, str) and r.strip()
    ]
    keywords = [
        k.get("display_name", "").strip()
        for k in (w.get("keywords") or [])
        if isinstance(k, dict) and k.get("display_name")
    ]
    topics = [
        t.get("display_name", "").strip()
        for t in (w.get("topics") or [])
        if isinstance(t, dict) and t.get("display_name")
    ]
    institutions: list[str] = []
    seen_inst = set()
    for auth in w.get("authorships") or []:
        for inst in auth.get("institutions") or []:
            name = (inst.get("display_name") or "").strip()
            if name and name.lower() not in seen_inst:
                seen_inst.add(name.lower())
                institutions.append(name)

    return {
        "openalex_id": oa_id,
        "abstract": abstract,
        "cited_by_count": cited_by,
        "referenced_works": refs,
        "keywords": keywords,
        "topics": topics,
        "institutions": institutions,
    }


def fetch_single_work(doi: str, mailto: str, api_key: str | None) -> tuple[str, dict | None, str]:
    encoded_doi = urllib.parse.quote(f"https://doi.org/{doi}", safe=":/")
    qs = {"mailto": mailto}
    if api_key:
        qs["api_key"] = api_key
    url = f"https://api.openalex.org/works/{encoded_doi}?{urllib.parse.urlencode(qs)}"
    req = urllib.request.Request(url, headers={"User-Agent": DEFAULT_USER_AGENT, "Accept": "application/json"})

    for attempt in range(3):
        try:
            with urllib.request.urlopen(req, timeout=20) as resp:
                data = json.loads(resp.read().decode("utf-8"))
                return doi, normalize_openalex_work(data), "ok"
        except urllib.error.HTTPError as e:
            if e.code == 404:
                return doi, None, "not_found"
            if e.code == 429:
                time.sleep(1.2 * (attempt + 1))
                continue
            return doi, None, f"http_{e.code}"
        except Exception as exc:
            if attempt == 2:
                return doi, None, f"err_{type(exc).__name__}"
            time.sleep(0.6 * (attempt + 1))
    return doi, None, "rate_limited"


def fetch_batch_works(dois: list[str], mailto: str, api_key: str) -> dict[str, dict]:
    filter_val = "doi:" + "|".join(f"https://doi.org/{d}" for d in dois)
    qs = urllib.parse.urlencode(
        {
            "filter": filter_val,
            "per-page": len(dois),
            "select": "id,doi,cited_by_count,referenced_works,abstract_inverted_index,topics,keywords,authorships",
            "mailto": mailto,
            "api_key": api_key,
        }
    )
    url = f"https://api.openalex.org/works?{qs}"
    req = urllib.request.Request(url, headers={"User-Agent": DEFAULT_USER_AGENT, "Accept": "application/json"})
    with urllib.request.urlopen(req, timeout=25) as resp:
        payload = json.loads(resp.read().decode("utf-8"))

    out: dict[str, dict] = {}
    for w in payload.get("results") or []:
        raw_doi = (w.get("doi") or "").replace("https://doi.org/", "").strip().lower()
        if raw_doi:
            out[raw_doi] = normalize_openalex_work(w)
    return out


def enrich_database(
    db_path: Path,
    conferences: list[str] | None = None,
    from_year: int = 2023,
    to_year: int = 2026,
    limit: int | None = None,
    workers: int = 6,
    mailto: str = DEFAULT_MAILTO,
    api_key: str | None = None,
    force: bool = False,
) -> dict:
    api_key = api_key or os.environ.get("OPENALEX_API_KEY") or None
    conn = init_db(db_path)

    where_clauses = ["year BETWEEN ? AND ?"]
    params: list = [from_year, to_year]
    if conferences:
        placeholders = ",".join("?" for _ in conferences)
        where_clauses.append(f"conference IN ({placeholders})")
        params.extend([c.lower() for c in conferences])
    if not force:
        where_clauses.append("(openalex_enriched_at IS NULL OR openalex_enriched_at = '')")

    sql = f"SELECT doi, raw_keywords_json, abstract FROM papers WHERE {' AND '.join(where_clauses)} ORDER BY year ASC, doi ASC"
    if limit and limit > 0:
        sql += f" LIMIT {int(limit)}"

    pending = conn.execute(sql, params).fetchall()
    total_pending = len(pending)
    if total_pending == 0:
        conn.close()
        print("[openalex] All matching papers are already enriched.")
        return {"processed": 0, "matched": 0, "with_abstract": 0, "with_refs": 0}

    mode = "batch (API key)" if api_key else f"single-work free ({workers} workers)"
    print(f"[openalex] Enriching {total_pending} papers using {mode}...")

    now_iso = datetime.now(timezone.utc).isoformat()
    stats = {"processed": 0, "matched": 0, "with_abstract": 0, "with_refs": 0, "not_found": 0, "errors": 0}
    existing_map = {row[0]: (json.loads(row[1] or "[]"), row[2] or "") for row in pending}

    def save_record(doi: str, enriched: dict | None, status: str) -> None:
        stats["processed"] += 1
        if enriched is None:
            if status == "not_found":
                stats["not_found"] += 1
                conn.execute("UPDATE papers SET openalex_enriched_at = ? WHERE doi = ?", (now_iso, doi))
            else:
                stats["errors"] += 1
            return

        stats["matched"] += 1
        if enriched["abstract"]:
            stats["with_abstract"] += 1
        if enriched["referenced_works"]:
            stats["with_refs"] += 1

        old_kws, old_abs = existing_map.get(doi, ([], ""))
        merged_kws = list(old_kws)
        seen_k = {k.lower() for k in merged_kws}
        for k in enriched["keywords"]:
            if k.lower() not in seen_k:
                seen_k.add(k.lower())
                merged_kws.append(k)

        final_abs = enriched["abstract"] or old_abs
        conn.execute(
            """
            UPDATE papers SET
                openalex_id = ?,
                abstract = ?,
                cited_by_count = MAX(cited_by_count, ?),
                referenced_works_json = ?,
                institutions_json = ?,
                openalex_topics_json = ?,
                raw_keywords_json = ?,
                openalex_enriched_at = ?
            WHERE doi = ?
            """,
            (
                enriched["openalex_id"],
                final_abs,
                enriched["cited_by_count"],
                json.dumps(enriched["referenced_works"], ensure_ascii=False),
                json.dumps(enriched["institutions"], ensure_ascii=False),
                json.dumps(enriched["topics"], ensure_ascii=False),
                json.dumps(merged_kws, ensure_ascii=False),
                now_iso,
                doi,
            ),
        )

    dois_list = [row[0] for row in pending]
    if api_key:
        for i in range(0, len(dois_list), 50):
            chunk = dois_list[i : i + 50]
            try:
                matched_map = fetch_batch_works(chunk, mailto=mailto, api_key=api_key)
                for d in chunk:
                    if d in matched_map:
                        save_record(d, matched_map[d], "ok")
                    else:
                        save_record(d, None, "not_found")
                conn.commit()
            except Exception as exc:
                print(f"  [batch err at {i}] {exc}")
                stats["errors"] += len(chunk)
            time.sleep(0.15)
    else:
        t0 = time.time()
        with concurrent.futures.ThreadPoolExecutor(max_workers=workers) as ex:
            futures = [ex.submit(fetch_single_work, d, mailto, None) for d in dois_list]
            for idx, fut in enumerate(concurrent.futures.as_completed(futures), 1):
                doi, enriched, status = fut.result()
                save_record(doi, enriched, status)
                if idx % 100 == 0 or idx == total_pending:
                    conn.commit()
                    elapsed = time.time() - t0
                    print(
                        f"  progress {idx}/{total_pending} ({elapsed:.1f}s) | "
                        f"matched={stats['matched']} abs={stats['with_abstract']} "
                        f"refs={stats['with_refs']} 404={stats['not_found']} err={stats['errors']}"
                    )

    conn.commit()
    conn.close()
    print(f"[openalex] Complete: {stats}")
    return stats


def main() -> None:
    parser = argparse.ArgumentParser(description="Enrich CumInCAD SQLite papers with OpenAlex abstracts, citations, and institutions.")
    parser.add_argument("--db", type=Path, default=Path(__file__).resolve().parent.parent / "data" / "cumincad.sqlite")
    parser.add_argument("--conferences", default="caadria,ecaade,acadia,sigradi")
    parser.add_argument("--from-year", type=int, default=2023)
    parser.add_argument("--to-year", type=int, default=2026)
    parser.add_argument("--limit", type=int, default=0, help="Max papers to enrich (0 = all pending)")
    parser.add_argument("--workers", type=int, default=6)
    parser.add_argument("--api-key", default=None)
    parser.add_argument("--force", action="store_true")
    args = parser.parse_args()

    confs = [c.strip().lower() for c in args.conferences.split(",") if c.strip()]
    enrich_database(
        db_path=args.db,
        conferences=confs,
        from_year=args.from_year,
        to_year=args.to_year,
        limit=args.limit or None,
        workers=args.workers,
        api_key=args.api_key,
        force=args.force,
    )


if __name__ == "__main__":
    main()
