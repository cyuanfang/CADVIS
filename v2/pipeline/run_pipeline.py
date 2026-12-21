#!/usr/bin/env python3
"""
CADVIS v2 Pipeline — Multi-Conference + OpenAlex One-Command Orchestrator

Usage:
  # Full run: fetch CAADRIA + eCAADe + ACADIA + SIGraDi (2023–2026), enrich with OpenAlex, build all graphs
  python3 v2/pipeline/run_pipeline.py

  # Single conference only
  python3 v2/pipeline/run_pipeline.py --conferences caadria --from-year 2023 --to-year 2026

  # Rebuild graphs offline from SQLite cache
  python3 v2/pipeline/run_pipeline.py --skip-fetch --skip-enrich
"""

from __future__ import annotations

import argparse
from pathlib import Path

from build_graphs import run_build
from enrich_openalex import enrich_database
from fetch_crossref import DEFAULT_CONFERENCES, export_jsonl, fetch_conference_papers


def main() -> None:
    base_data = Path(__file__).resolve().parent.parent / "data"
    parser = argparse.ArgumentParser(description="Run end-to-end CADVIS v2 multi-conference pipeline.")
    parser.add_argument("--conferences", default=",".join(DEFAULT_CONFERENCES))
    parser.add_argument("--from-year", type=int, default=2023)
    parser.add_argument("--to-year", type=int, default=2026)
    parser.add_argument("--skip-fetch", action="store_true", help="Skip Crossref API fetch.")
    parser.add_argument("--skip-enrich", action="store_true", help="Skip OpenAlex API enrichment.")
    parser.add_argument("--enrich-limit", type=int, default=0, help="Max pending papers to enrich per run (0 = all).")
    parser.add_argument("--workers", type=int, default=6)
    parser.add_argument("--api-key", default=None, help="Optional OpenAlex API key for 50-DOI batch mode.")
    parser.add_argument("--db", type=Path, default=base_data / "cumincad.sqlite")
    parser.add_argument("--out-dir", type=Path, default=base_data)
    args = parser.parse_args()

    confs = [c.strip().lower() for c in args.conferences.split(",") if c.strip()]

    if not args.skip_fetch:
        for conf in confs:
            fetch_conference_papers(conf, args.from_year, args.to_year, args.db)

    if not args.skip_enrich:
        enrich_database(
            db_path=args.db,
            conferences=confs,
            from_year=args.from_year,
            to_year=args.to_year,
            limit=args.enrich_limit or None,
            workers=args.workers,
            api_key=args.api_key,
        )

    export_jsonl(
        args.db,
        args.out_dir / f"papers_{args.from_year}_{args.to_year}.jsonl",
        confs,
        args.from_year,
        args.to_year,
    )

    run_build(
        db_path=args.db,
        out_dir=args.out_dir,
        conferences=confs,
        from_year=args.from_year,
        to_year=args.to_year,
    )


if __name__ == "__main__":
    main()
