#!/usr/bin/env python3
"""
validate_qbank.py — Strict validator for 200-question chapter QBank JSON files.

Validates:
  - Valid JSON array of exactly 200 question objects
  - JSON Schema compliance for every record
  - Unique IDs matching abbas_chXX_qNNN
  - Exact mandatory type distribution:
      clinical: 60 (30%)
      experimental: 60 (30%)
      conceptual: 50 (25%)
      data_analysis: 30 (15%)
  - Valid correct option (A|B|C|D) and all 4 options present & distinct
  - distractor_notes explains EXACTLY the 3 incorrect options
  - Non-empty abbas_ref and explanation
  - No duplicate question stems
  - Presence of anti-duplication log chXX-covered.log

Usage:
    .venv/bin/python scripts/validate_qbank.py --chapter 1
    .venv/bin/python scripts/validate_qbank.py --all
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from collections import Counter
from pathlib import Path
from typing import Any

from jsonschema import Draft202012Validator


REQUIRED_TOTAL = 200
REQUIRED_TYPE_COUNTS = {
    "clinical": 60,
    "experimental": 60,
    "conceptual": 50,
    "data_analysis": 30,
}
VALID_OPTIONS = ("A", "B", "C", "D")

QUESTION_SCHEMA: dict[str, Any] = {
    "type": "object",
    "required": [
        "id",
        "subtopic",
        "type",
        "difficulty",
        "stem",
        "options",
        "correct",
        "explanation",
        "distractor_notes",
        "abbas_ref",
        "related_molecules",
    ],
    "additionalProperties": False,
    "properties": {
        "id": {"type": "string", "pattern": r"^abbas_ch\d{2}_q\d{3}$"},
        "subtopic": {"type": "string", "minLength": 2},
        "type": {"type": "string", "enum": list(REQUIRED_TYPE_COUNTS.keys())},
        "difficulty": {"type": "string", "enum": ["hard", "very_hard"]},
        "stem": {"type": "string", "minLength": 20},
        "options": {
            "type": "object",
            "required": list(VALID_OPTIONS),
            "additionalProperties": False,
            "properties": {k: {"type": "string", "minLength": 1} for k in VALID_OPTIONS},
        },
        "correct": {"type": "string", "enum": list(VALID_OPTIONS)},
        "explanation": {"type": "string", "minLength": 20},
        "distractor_notes": {
            "type": "object",
            "minProperties": 3,
            "maxProperties": 3,
            "additionalProperties": {"type": "string", "minLength": 5},
        },
        "abbas_ref": {"type": "string", "minLength": 4},
        "related_molecules": {
            "type": "array",
            "items": {"type": "string", "minLength": 1},
        },
    },
}


def normalize_text(text: str) -> str:
    return re.sub(r"\s+", " ", text.strip().lower())


def load_known_molecules(path: Path = Path("data/molecules-db.json")) -> set[str]:
    if not path.exists():
        return set()
    try:
        raw = json.loads(path.read_text(encoding="utf-8"))
        items = raw if isinstance(raw, list) else raw.get("molecules", [])
        return {str(m.get("id", "")).strip() for m in items if isinstance(m, dict) and m.get("id")}
    except Exception:
        return set()


def validate_chapter_file(chapter_num: int, qbank_dir: Path = Path("data/qbank")) -> tuple[bool, list[str], list[str], dict[str, Any]]:
    code = f"ch{chapter_num:02d}"
    json_path = qbank_dir / f"{code}.json"
    log_path = qbank_dir / f"{code}-covered.log"

    errors: list[str] = []
    warnings: list[str] = []
    stats: dict[str, Any] = {"chapter": chapter_num, "code": code, "file": str(json_path)}

    if not json_path.exists():
        return False, [f"QBank file not found: {json_path}"], warnings, stats

    try:
        data = json.loads(json_path.read_text(encoding="utf-8"))
    except json.JSONDecodeError as exc:
        return False, [f"Invalid JSON syntax in {json_path}: {exc}"], warnings, stats

    if not isinstance(data, list):
        return False, [f"Top-level JSON in {json_path} must be a list of 200 question objects."], warnings, stats

    validator = Draft202012Validator(QUESTION_SCHEMA)
    known_molecules = load_known_molecules()

    total = len(data)
    stats["total"] = total
    if total != REQUIRED_TOTAL:
        errors.append(f"Expected exactly {REQUIRED_TOTAL} questions, found {total}.")

    id_prefix = f"abbas_{code}_q"
    seen_ids: set[str] = set()
    seen_stems: dict[str, str] = {}
    type_counts: Counter[str] = Counter()
    diff_counts: Counter[str] = Counter()
    subtopic_counts: Counter[str] = Counter()
    missing_mol_refs: set[str] = set()

    for idx, q in enumerate(data, start=1):
        label = f"Question #{idx}"
        if not isinstance(q, dict):
            errors.append(f"{label}: entry is not a JSON object.")
            continue

        qid = q.get("id", f"<missing-id-{idx}>")
        label = f"Question #{idx} ({qid})"

        # Schema check
        schema_errs = sorted(validator.iter_errors(q), key=lambda e: list(e.path))
        for err in schema_errs:
            loc = ".".join(str(p) for p in err.path) or "<root>"
            errors.append(f"{label} [{loc}]: {err.message}")

        # Chapter prefix check
        if isinstance(qid, str):
            if not qid.startswith(id_prefix):
                errors.append(f"{label}: ID must start with '{id_prefix}'.")
            if qid in seen_ids:
                errors.append(f"{label}: Duplicate question ID '{qid}'.")
            seen_ids.add(qid)

        # Stem duplication check
        stem = q.get("stem", "")
        if isinstance(stem, str) and stem.strip():
            norm = normalize_text(stem)
            if norm in seen_stems:
                errors.append(f"{label}: Duplicate stem detected (same as {seen_stems[norm]}).")
            else:
                seen_stems[norm] = str(qid)

        # Options distinctness check
        opts = q.get("options")
        if isinstance(opts, dict):
            norm_opts = [normalize_text(str(opts.get(k, ""))) for k in VALID_OPTIONS]
            if len(set(norm_opts)) < 4:
                errors.append(f"{label}: Two or more options have identical text.")

        # Distractor notes exact-3-wrong-keys check
        correct = q.get("correct")
        dnotes = q.get("distractor_notes")
        if correct in VALID_OPTIONS and isinstance(dnotes, dict):
            expected_wrong = set(VALID_OPTIONS) - {correct}
            actual_keys = set(dnotes.keys())
            if actual_keys != expected_wrong:
                errors.append(
                    f"{label}: distractor_notes keys {sorted(actual_keys)} must equal "
                    f"incorrect options {sorted(expected_wrong)} (correct={correct})."
                )
            for k, v in dnotes.items():
                if not isinstance(v, str) or len(v.strip()) < 5:
                    errors.append(f"{label}: distractor_notes['{k}'] is too short or empty.")

        # Track stats
        qtype = q.get("type")
        if isinstance(qtype, str):
            type_counts[qtype] += 1
        diff = q.get("difficulty")
        if isinstance(diff, str):
            diff_counts[diff] += 1
        sub = q.get("subtopic")
        if isinstance(sub, str) and sub.strip():
            subtopic_counts[sub.strip()] += 1

        # Optional cross-check with molecules-db.json
        rel_mols = q.get("related_molecules", [])
        if known_molecules and isinstance(rel_mols, list):
            for mid in rel_mols:
                if mid not in known_molecules:
                    missing_mol_refs.add(mid)

    # Check mandatory type distribution
    for qtype, required_count in REQUIRED_TYPE_COUNTS.items():
        actual = type_counts.get(qtype, 0)
        if actual != required_count:
            errors.append(
                f"Type distribution mismatch for '{qtype}': expected {required_count}, found {actual}."
            )

    # Check anti-duplication log
    if not log_path.exists():
        warnings.append(f"Anti-duplication memory log missing: {log_path}")
    elif len(log_path.read_text(encoding="utf-8").strip()) < 20:
        warnings.append(f"Anti-duplication memory log looks nearly empty: {log_path}")

    if missing_mol_refs:
        warnings.append(
            f"{len(missing_mol_refs)} related_molecules IDs not yet in data/molecules-db.json: "
            + ", ".join(sorted(missing_mol_refs)[:10])
        )

    stats["types"] = dict(type_counts)
    stats["difficulties"] = dict(diff_counts)
    stats["subtopics_count"] = len(subtopic_counts)
    return len(errors) == 0, errors, warnings, stats


def main() -> int:
    parser = argparse.ArgumentParser(description="Validate Abbas Immunology QBank JSON files")
    group = parser.add_mutually_exclusive_group(required=True)
    group.add_argument("--chapter", type=int, help="Chapter number to validate (e.g., 1)")
    group.add_argument("--all", action="store_true", help="Validate all ch*.json files in data/qbank/")
    parser.add_argument("--qbank-dir", default="data/qbank", help="QBank directory")
    args = parser.parse_args()

    qbank_dir = Path(args.qbank_dir)
    chapters: list[int] = []
    if args.all:
        for p in sorted(qbank_dir.glob("ch*.json")):
            m = re.match(r"^ch(\d{2})\.json$", p.name)
            if m:
                chapters.append(int(m.group(1)))
        if not chapters:
            print(f"[INFO] No chapter QBank files found in {qbank_dir}.")
            return 0
    else:
        chapters = [args.chapter]

    all_ok = True
    for ch in chapters:
        ok, errors, warnings, stats = validate_chapter_file(ch, qbank_dir)
        status = "PASS" if ok else "FAIL"
        print(f"\n=== QBank Validation [{stats['code']}] : {status} ===")
        print(f"  File: {stats['file']}")
        print(f"  Total Questions: {stats.get('total', 0)} / {REQUIRED_TOTAL}")
        if stats.get("types"):
            dist_str = ", ".join(
                f"{k}={stats['types'].get(k, 0)}/{v}" for k, v in REQUIRED_TYPE_COUNTS.items()
            )
            print(f"  Type Distribution: {dist_str}")
        if stats.get("difficulties"):
            print(f"  Difficulties: {stats['difficulties']} | Subtopics: {stats.get('subtopics_count', 0)}")

        if warnings:
            print(f"  Warnings ({len(warnings)}):")
            for w in warnings:
                print(f"    [WARN] {w}")

        if errors:
            all_ok = False
            print(f"  Errors ({len(errors)}):")
            for e in errors[:50]:
                print(f"    [ERR] {e}")
            if len(errors) > 50:
                print(f"    ... and {len(errors) - 50} more errors.")

    return 0 if all_ok else 1


if __name__ == "__main__":
    raise SystemExit(main())
