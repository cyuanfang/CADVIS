#!/usr/bin/env python3
"""
CADVIS v2 Pipeline — Multi-Conference Crossref API Fetcher for CumInCAD (DOI Prefix 10.52842)

Supports CAADRIA, eCAADe, ACADIA, and SIGraDi (plus ASCAAD when indexed).
Stores papers incrementally in v2/data/cumincad.sqlite while preserving any
existing OpenAlex enrichment fields on re-fetch.

Uses Python standard library only.
"""

from __future__ import annotations

import argparse
import json
import re
import sqlite3
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

CROSSREF_PREFIX = "10.52842"
DEFAULT_USER_AGENT = "CADVIS-Pipeline/2.1 (Academic Bibliometrics; https://github.com/cyuanfang/CADVIS)"

CONFERENCE_PATTERNS = {
    "caadria": {
        "container_query": "CAADRIA",
        "doi_substring": "conf.caadria.",
        "label": "CAADRIA",
        "region": "Asia-Pacific",
    },
    "ecaade": {
        "container_query": "eCAADe",
        "doi_substring": "conf.ecaade.",
        "label": "eCAADe",
        "region": "Europe",
    },
    "acadia": {
        "container_query": "ACADIA",
        "doi_substring": "conf.acadia.",
        "label": "ACADIA",
        "region": "North America",
    },
    "sigradi": {
        "container_query": "SIGraDi",
        "doi_substring": "conf.sigradi.",
        "label": "SIGraDi",
        "region": "Latin America",
    },
    "ascaad": {
        "container_query": "ASCAAD",
        "doi_substring": "conf.ascaad.",
        "label": "ASCAAD",
        "region": "Arab Region",
    },
}

DEFAULT_CONFERENCES = ("caadria", "ecaade", "acadia", "sigradi")


def normalize_author_name(given: str | None, family: str | None) -> str:
    parts = [p.strip() for p in (given or "", family or "") if p and p.strip()]
    raw = " ".join(parts)
    return re.sub(r"\s+", " ", raw).strip(" ,;")


def extract_cumincad_id(primary_url: str | None, doi: str) -> str:
    if primary_url:
        m = re.search(r"/paper/([A-Za-z0-9_.-]+)", primary_url)
        if m:
            return m.group(1)
        m2 = re.search(r"Show\?([A-Za-z0-9_.-]+)", primary_url)
        if m2:
            return m2.group(1)
    return re.sub(r"[^A-Za-z0-9_.-]+", "_", doi.split("/", 1)[-1])


def extract_year(item: dict) -> int | None:
    for key in ("issued", "published-print", "published-online", "published", "created"):
        dp = (item.get(key) or {}).get("date-parts")
        if dp and dp[0] and isinstance(dp[0][0], int):
            return dp[0][0]
    m = re.search(r"\.(\d{4})\.", item.get("DOI", ""))
    return int(m.group(1)) if m else None


def init_db(db_path: Path) -> sqlite3.Connection:
    db_path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(db_path)
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS papers (
            doi TEXT PRIMARY KEY,
            cumincad_id TEXT NOT NULL,
            conference TEXT NOT NULL,
            year INTEGER NOT NULL,
            title TEXT NOT NULL,
            authors_json TEXT NOT NULL,
            container_title TEXT,
            volume TEXT,
            page TEXT,
            cumincad_url TEXT,
            cited_by_count INTEGER DEFAULT 0,
            abstract TEXT DEFAULT '',
            raw_keywords_json TEXT DEFAULT '[]',
            fetched_at TEXT NOT NULL,
            openalex_id TEXT DEFAULT '',
            referenced_works_json TEXT DEFAULT '[]',
            institutions_json TEXT DEFAULT '[]',
            openalex_topics_json TEXT DEFAULT '[]',
            openalex_enriched_at TEXT DEFAULT ''
        )
        """
    )
    # Schema migration for existing DBs
    existing_cols = {row[1] for row in conn.execute("PRAGMA table_info(papers)").fetchall()}
    migrations = [
        ("openalex_id", "TEXT DEFAULT ''"),
        ("referenced_works_json", "TEXT DEFAULT '[]'"),
        ("institutions_json", "TEXT DEFAULT '[]'"),
        ("openalex_topics_json", "TEXT DEFAULT '[]'"),
        ("openalex_enriched_at", "TEXT DEFAULT ''"),
    ]
    for col, col_def in migrations:
        if col not in existing_cols:
            conn.execute(f"ALTER TABLE papers ADD COLUMN {col} {col_def}")

    conn.execute("CREATE INDEX IF NOT EXISTS idx_papers_conf_year ON papers(conference, year)")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_papers_oa_id ON papers(openalex_id)")
    conn.commit()
    return conn


def fetch_json_with_retry(url: str, user_agent: str, retries: int = 3, delay: float = 1.0) -> dict:
    req = urllib.request.Request(url, headers={"User-Agent": user_agent, "Accept": "application/json"})
    for attempt in range(1, retries + 1):
        try:
            with urllib.request.urlopen(req, timeout=25) as resp:
                return json.loads(resp.read().decode("utf-8"))
        except (urllib.error.URLError, TimeoutError, json.JSONDecodeError) as exc:
            if attempt == retries:
                raise RuntimeError(f"Crossref request failed after {retries} attempts: {exc}") from exc
            time.sleep(delay * attempt)
    raise RuntimeError("Unreachable")


def fetch_conference_papers(
    conference: str,
    from_year: int,
    to_year: int,
    db_path: Path,
    user_agent: str = DEFAULT_USER_AGENT,
    polite_delay: float = 0.35,
) -> dict:
    conf_key = conference.lower()
    if conf_key not in CONFERENCE_PATTERNS:
        raise ValueError(f"Unsupported conference '{conference}'. Choose from: {list(CONFERENCE_PATTERNS)}")

    conf_cfg = CONFERENCE_PATTERNS[conf_key]
    conn = init_db(db_path)
    fetched_at = datetime.now(timezone.utc).isoformat()

    total_saved = 0
    per_year_counts: dict[int, int] = {}

    for year in range(from_year, to_year + 1):
        cursor = "*"
        year_count = 0
        page_num = 0
        print(f"[fetch] {conf_cfg['label']} {year} via Crossref prefix {CROSSREF_PREFIX}...")

        while True:
            page_num += 1
            params = urllib.parse.urlencode(
                {
                    "filter": f"type:proceedings-article,from-pub-date:{year}-01-01,until-pub-date:{year}-12-31",
                    "query.container-title": conf_cfg["container_query"],
                    "rows": 250,
                    "cursor": cursor,
                }
            )
            url = f"https://api.crossref.org/prefixes/{CROSSREF_PREFIX}/works?{params}"
            payload = fetch_json_with_retry(url, user_agent=user_agent)
            msg = payload.get("message", {})
            items = msg.get("items", [])
            next_cursor = msg.get("next-cursor")

            if not items:
                break

            batch_inserted = 0
            for item in items:
                doi = (item.get("DOI") or "").strip().lower()
                if not doi or conf_cfg["doi_substring"] not in doi:
                    continue

                pub_year = extract_year(item) or year
                if pub_year < from_year or pub_year > to_year:
                    continue

                titles = item.get("title") or []
                title = re.sub(r"\s+", " ", titles[0]).strip() if titles else ""
                if not title:
                    continue

                authors = []
                for a in item.get("author") or []:
                    name = normalize_author_name(a.get("given"), a.get("family"))
                    if name and name not in authors:
                        authors.append(name)

                primary_url = ((item.get("resource") or {}).get("primary") or {}).get("URL") or ""
                if primary_url.startswith("http://papers.cumincad.org"):
                    primary_url = primary_url.replace("http://", "https://", 1)
                cumincad_id = extract_cumincad_id(primary_url, doi)
                if not primary_url:
                    primary_url = f"https://papers.cumincad.org/cgi-bin/works/paper/{cumincad_id}"

                containers = item.get("container-title") or []
                container_title = containers[-1] if containers else conf_cfg["label"]
                abstract = re.sub(r"<[^>]+>", " ", item.get("abstract") or "")
                abstract = re.sub(r"\s+", " ", abstract).strip()
                raw_keywords = item.get("subject") or []
                cited_by = int(item.get("is-referenced-by-count") or 0)

                # Upsert while preserving existing OpenAlex enrichment columns
                conn.execute(
                    """
                    INSERT INTO papers (
                        doi, cumincad_id, conference, year, title, authors_json,
                        container_title, volume, page, cumincad_url,
                        cited_by_count, abstract, raw_keywords_json, fetched_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    ON CONFLICT(doi) DO UPDATE SET
                        cumincad_id = excluded.cumincad_id,
                        conference = excluded.conference,
                        year = excluded.year,
                        title = excluded.title,
                        authors_json = excluded.authors_json,
                        container_title = excluded.container_title,
                        volume = excluded.volume,
                        page = excluded.page,
                        cumincad_url = excluded.cumincad_url,
                        cited_by_count = MAX(papers.cited_by_count, excluded.cited_by_count),
                        abstract = CASE WHEN papers.abstract != '' THEN papers.abstract ELSE excluded.abstract END,
                        fetched_at = excluded.fetched_at
                    """,
                    (
                        doi,
                        cumincad_id,
                        conf_key,
                        pub_year,
                        title,
                        json.dumps(authors, ensure_ascii=False),
                        container_title,
                        str(item.get("volume") or ""),
                        str(item.get("page") or ""),
                        primary_url,
                        cited_by,
                        abstract,
                        json.dumps(raw_keywords, ensure_ascii=False),
                        fetched_at,
                    ),
                )
                batch_inserted += 1

            conn.commit()
            year_count += batch_inserted
            total_saved += batch_inserted
            print(f"  page {page_num}: +{batch_inserted} matched (year total: {year_count})")

            if not next_cursor or next_cursor == cursor or len(items) < 250:
                break
            cursor = next_cursor
            time.sleep(polite_delay)

        per_year_counts[year] = year_count
        time.sleep(polite_delay)

    conn.close()
    return {"conference": conf_key, "total_saved": total_saved, "per_year": per_year_counts}


def export_jsonl(db_path: Path, jsonl_path: Path, conferences: list[str], from_year: int, to_year: int) -> int:
    conn = sqlite3.connect(db_path)
    placeholders = ",".join("?" for _ in conferences)
    rows = conn.execute(
        f"""
        SELECT doi, cumincad_id, conference, year, title, authors_json,
               container_title, volume, page, cumincad_url, cited_by_count,
               abstract, raw_keywords_json, openalex_id, referenced_works_json,
               institutions_json, openalex_topics_json, fetched_at
        FROM papers
        WHERE conference IN ({placeholders}) AND year BETWEEN ? AND ?
        ORDER BY conference ASC, year ASC, cumincad_id ASC
        """,
        (*conferences, from_year, to_year),
    ).fetchall()
    conn.close()

    jsonl_path.parent.mkdir(parents=True, exist_ok=True)
    with jsonl_path.open("w", encoding="utf-8") as fp:
        for r in rows:
            record = {
                "doi": r[0],
                "cumincad_id": r[1],
                "conference": r[2],
                "year": r[3],
                "title": r[4],
                "authors": json.loads(r[5]),
                "container_title": r[6],
                "volume": r[7],
                "page": r[8],
                "cumincad_url": r[9],
                "cited_by_count": r[10],
                "abstract": r[11],
                "raw_keywords": json.loads(r[12]),
                "openalex_id": r[13],
                "referenced_works": json.loads(r[14] or "[]"),
                "institutions": json.loads(r[15] or "[]"),
                "openalex_topics": json.loads(r[16] or "[]"),
                "fetched_at": r[17],
            }
            fp.write(json.dumps(record, ensure_ascii=False) + "\n")
    return len(rows)


def main() -> None:
    parser = argparse.ArgumentParser(description="Fetch CumInCAD multi-conference metadata from Crossref API.")
    parser.add_argument(
        "--conferences",
        default=",".join(DEFAULT_CONFERENCES),
        help="Comma-separated conferences (caadria,ecaade,acadia,sigradi)",
    )
    parser.add_argument("--from-year", type=int, default=2023)
    parser.add_argument("--to-year", type=int, default=2026)
    parser.add_argument("--db", type=Path, default=Path(__file__).resolve().parent.parent / "data" / "cumincad.sqlite")
    args = parser.parse_args()

    confs = [c.strip().lower() for c in args.conferences.split(",") if c.strip()]
    for conf in confs:
        stats = fetch_conference_papers(conf, args.from_year, args.to_year, args.db)
        print(f"[done] {conf.upper()}: {stats['total_saved']} papers -> {stats['per_year']}")


if __name__ == "__main__":
    main()
