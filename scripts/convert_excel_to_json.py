#!/usr/bin/env python3
import argparse
import hashlib
import json
import sys
import unicodedata
from datetime import datetime, timezone
from pathlib import Path

from openpyxl import load_workbook

FALLBACK_PDF = "pdf/sample.pdf"
HEADER_SCAN_LIMIT = 30

ALIASES = {
    "domaine_fonctionnel": {
        "domaine_fonctionnel",
        "domaine fonctionnel",
    },
    "famille": {
        "famille",
    },
    "intitule_er": {
        "intitule_emploi_reference_erxxxxxx",
        "intitule emploi reference erxxxxxx",
        "intitule_emploi_reference",
        "intitule emploi reference",
        "emploi_reference",
        "emploi reference",
        "er",
        "intitule_er",
    },
    "intitule_metier_fp": {
        "intitule_metier_fpxxxxxx",
        "intitule metier fpxxxxxx",
        "intitule_metier_fp",
        "intitule metier fp",
        "metier_fp",
        "metier fp",
        "fp",
    },
    "famille_metiers_proposee": {
        "famille_metiers_proposee",
        "famille metiers proposee",
        "famille métiers proposée",
        "famille métiers proposee",
    },
    "libelle_metier_propose": {
        "libelle_metier_propose",
        "libelle metier propose",
        "libellé métier proposé",
        "libelle métier propose",
    },
    "code_metier_ingres": {
        "code_metier_ingres",
        "code metier ingres",
        "code métier ingres",
    },
    "file_pdf": {
        "file_pdf",
        "file pdf",
        "pdf",
        "fichier_pdf",
        "fichier pdf",
    },
}

LEGACY_REQUIRED_KEYS = [
    "domaine_fonctionnel",
    "famille",
    "intitule_er",
    "intitule_metier_fp",
]

PROPOSED_REQUIRED_KEYS = [
    "famille_metiers_proposee",
    "libelle_metier_propose",
]


def normalize_header(value: str) -> str:
    text = str(value or "").strip()
    text = unicodedata.normalize("NFD", text)
    text = "".join(char for char in text if unicodedata.category(char) != "Mn")
    text = text.lower()
    for token in ["(", ")", "[", "]"]:
        text = text.replace(token, " ")
    cleaned = []
    for char in text:
        if char.isalnum():
            cleaned.append(char)
        else:
            cleaned.append(" ")
    return "_".join("".join(cleaned).split())


def canonical_key(header: str) -> str | None:
    normalized = normalize_header(header)
    for key, aliases in ALIASES.items():
        normalized_aliases = {normalize_header(alias) for alias in aliases}
        if normalized in normalized_aliases:
            return key
    return None


def normalize_cell(value) -> str:
    if value is None:
        return ""
    return str(value).strip()


def build_item_id(prefix: str, parts: list[str], length: int = 12) -> str:
    digest = hashlib.sha1("||".join(parts).encode("utf-8")).hexdigest()[:length]
    return f"{prefix}-{digest}"


def get_or_create_child(parent: dict, name: str, level: str, path: list[str]) -> dict:
    parent.setdefault("_index", {})
    key = (level, name)

    if key not in parent["_index"]:
        child = {
            "id": build_item_id(level, path + [name], 10),
            "name": name,
            "level": level,
            "children": [],
        }
        parent["_index"][key] = child
        parent["children"].append(child)

    return parent["_index"][key]


def strip_indexes(node: dict) -> None:
    node.pop("_index", None)
    for child in node.get("children", []):
        strip_indexes(child)


def compute_leaf_count(node: dict) -> int:
    children = node.get("children", [])
    if not children:
        node["leafCount"] = 1
        return 1

    total = sum(compute_leaf_count(child) for child in children)
    node["leafCount"] = total
    return total


def ordered_sheets(workbook) -> list:
    preferred = []
    remaining = []

    for sheet in workbook.worksheets:
        if sheet.title.strip().lower() == "tcd":
            preferred.append(sheet)
        else:
            remaining.append(sheet)

    return preferred + remaining


def find_source_layout(workbook) -> dict:
    legacy_candidate = None

    for sheet in ordered_sheets(workbook):
        max_row = min(HEADER_SCAN_LIMIT, sheet.max_row or HEADER_SCAN_LIMIT)
        for row_index, row in enumerate(
            sheet.iter_rows(min_row=1, max_row=max_row, values_only=True),
            start=1,
        ):
            raw_headers = [normalize_cell(cell) for cell in row]
            canonical_headers = [canonical_key(header) for header in raw_headers]
            header_keys = {key for key in canonical_headers if key}

            if set(PROPOSED_REQUIRED_KEYS).issubset(header_keys):
                return {
                    "sheet": sheet,
                    "sheet_name": sheet.title,
                    "header_row": row_index,
                    "canonical_headers": canonical_headers,
                    "format": "proposed_2_levels",
                }

            if legacy_candidate is None and set(LEGACY_REQUIRED_KEYS).issubset(header_keys):
                legacy_candidate = {
                    "sheet": sheet,
                    "sheet_name": sheet.title,
                    "header_row": row_index,
                    "canonical_headers": canonical_headers,
                    "format": "legacy_4_levels",
                }

    if legacy_candidate is not None:
        return legacy_candidate

    raise ValueError(
        "Impossible de reperer une ligne d'en-tete compatible dans le fichier Excel."
    )


def read_proposed_rows(layout: dict) -> tuple[list[dict], int]:
    sheet = layout["sheet"]
    rows = []
    skipped = 0
    seen = set()
    current_family = ""

    for excel_row in sheet.iter_rows(min_row=layout["header_row"] + 1, values_only=True):
        values = {
            layout["canonical_headers"][index]: normalize_cell(value)
            for index, value in enumerate(excel_row)
            if index < len(layout["canonical_headers"]) and layout["canonical_headers"][index]
        }

        if not any(values.values()):
            continue

        if values.get("famille_metiers_proposee"):
            current_family = values["famille_metiers_proposee"]

        family = values.get("famille_metiers_proposee") or current_family
        label = values.get("libelle_metier_propose", "")
        code = values.get("code_metier_ingres", "")

        if normalize_header(family) == "total_general" and not label and not code:
            continue

        if not family and not label and not code:
            continue

        if not family or not label:
            skipped += 1
            continue

        dedupe_key = (family, label)
        if dedupe_key in seen:
            continue
        seen.add(dedupe_key)

        rows.append(
            {
                "famille_metiers_proposee": family,
                "libelle_metier_propose": label,
                "code_metier_ingres": code,
                "file_pdf": values.get("file_pdf", ""),
            }
        )

    return rows, skipped


def read_legacy_rows(layout: dict) -> tuple[list[dict], int]:
    sheet = layout["sheet"]
    rows = []
    skipped = 0
    seen = set()

    for excel_row in sheet.iter_rows(min_row=layout["header_row"] + 1, values_only=True):
        values = {
            layout["canonical_headers"][index]: normalize_cell(value)
            for index, value in enumerate(excel_row)
            if index < len(layout["canonical_headers"]) and layout["canonical_headers"][index]
        }

        required_values = [values.get(key, "") for key in LEGACY_REQUIRED_KEYS]
        if not any(required_values):
            continue

        if not all(required_values):
            skipped += 1
            continue

        dedupe_key = tuple(values[key] for key in LEGACY_REQUIRED_KEYS)
        if dedupe_key in seen:
            continue
        seen.add(dedupe_key)

        rows.append(
            {
                "domaine_fonctionnel": values["domaine_fonctionnel"],
                "famille": values["famille"],
                "intitule_er": values["intitule_er"],
                "intitule_metier_fp": values["intitule_metier_fp"],
                "file_pdf": values.get("file_pdf", ""),
            }
        )

    return rows, skipped


def read_rows(workbook_path: Path) -> tuple[list[dict], int, dict]:
    workbook = load_workbook(workbook_path, data_only=True, read_only=True)
    layout = find_source_layout(workbook)

    if layout["format"] == "proposed_2_levels":
        rows, skipped = read_proposed_rows(layout)
    else:
        rows, skipped = read_legacy_rows(layout)

    return rows, skipped, layout


def build_proposed_output(
    rows: list[dict],
    source_file: str,
    source_sheet: str,
    skipped_rows: int,
    fallback_pdf: str,
) -> dict:
    root = {
        "id": "root",
        "name": "Cartographie RMFP",
        "level": "root",
        "children": [],
    }
    records = []

    for row in rows:
        family = get_or_create_child(
            root,
            row["famille_metiers_proposee"],
            "famille_metier_proposee",
            [root["name"]],
        )

        leaf_path = [
            root["name"],
            row["famille_metiers_proposee"],
            row["libelle_metier_propose"],
        ]
        leaf_id = build_item_id(
            "metier_propose",
            [
                row["famille_metiers_proposee"],
                row["code_metier_ingres"],
                row["libelle_metier_propose"],
            ],
        )

        leaf = {
            "id": leaf_id,
            "name": row["libelle_metier_propose"],
            "level": "metier_propose",
            "code_metier_ingres": row["code_metier_ingres"],
            "file_pdf": row["file_pdf"] or fallback_pdf,
            "path": leaf_path,
        }
        family["children"].append(leaf)

        records.append(
            {
                "id": leaf_id,
                "famille_metiers_proposee": row["famille_metiers_proposee"],
                "libelle_metier_propose": row["libelle_metier_propose"],
                "code_metier_ingres": row["code_metier_ingres"],
                "file_pdf": row["file_pdf"] or fallback_pdf,
                "path": leaf_path,
            }
        )

    strip_indexes(root)
    compute_leaf_count(root)

    return {
        "fallbackPdf": fallback_pdf,
        "meta": {
            "source_file": source_file,
            "source_sheet": source_sheet,
            "source_format": "proposed_2_levels",
            "generated_at": datetime.now(timezone.utc)
            .replace(microsecond=0)
            .isoformat()
            .replace("+00:00", "Z"),
            "total_records": len(records),
            "skipped_rows": skipped_rows,
            "levels": [
                "Famille metiers proposee",
                "Libelle metier propose",
            ],
        },
        "tree": root,
        "records": records,
    }


def build_legacy_output(
    rows: list[dict],
    source_file: str,
    source_sheet: str,
    skipped_rows: int,
    fallback_pdf: str,
) -> dict:
    root = {
        "id": "root",
        "name": "Cartographie RMFP",
        "level": "root",
        "children": [],
    }
    records = []

    for row in rows:
        domain = get_or_create_child(
            root,
            row["domaine_fonctionnel"],
            "domaine",
            [root["name"]],
        )
        family = get_or_create_child(
            domain,
            row["famille"],
            "famille",
            [root["name"], row["domaine_fonctionnel"]],
        )
        emploi = get_or_create_child(
            family,
            row["intitule_er"],
            "emploi_reference",
            [root["name"], row["domaine_fonctionnel"], row["famille"]],
        )

        leaf_path = [
            root["name"],
            row["domaine_fonctionnel"],
            row["famille"],
            row["intitule_er"],
            row["intitule_metier_fp"],
        ]
        leaf_id = build_item_id("leaf", leaf_path)

        leaf = {
            "id": leaf_id,
            "name": row["intitule_metier_fp"],
            "level": "metier_fp",
            "file_pdf": row["file_pdf"] or fallback_pdf,
            "path": leaf_path,
        }
        emploi["children"].append(leaf)

        records.append(
            {
                "id": leaf_id,
                "domaine_fonctionnel": row["domaine_fonctionnel"],
                "famille": row["famille"],
                "intitule_er": row["intitule_er"],
                "intitule_metier_fp": row["intitule_metier_fp"],
                "file_pdf": row["file_pdf"] or fallback_pdf,
                "path": leaf_path,
            }
        )

    strip_indexes(root)
    compute_leaf_count(root)

    return {
        "fallbackPdf": fallback_pdf,
        "meta": {
            "source_file": source_file,
            "source_sheet": source_sheet,
            "source_format": "legacy_4_levels",
            "generated_at": datetime.now(timezone.utc)
            .replace(microsecond=0)
            .isoformat()
            .replace("+00:00", "Z"),
            "total_records": len(records),
            "skipped_rows": skipped_rows,
            "levels": [
                "Domaine fonctionnel",
                "Famille",
                "Intitule Emploi Reference",
                "Intitule Metier FP",
            ],
        },
        "tree": root,
        "records": records,
    }


def build_output(
    rows: list[dict],
    source_file: str,
    source_sheet: str,
    source_format: str,
    skipped_rows: int,
    fallback_pdf: str,
) -> dict:
    if source_format == "proposed_2_levels":
        return build_proposed_output(
            rows=rows,
            source_file=source_file,
            source_sheet=source_sheet,
            skipped_rows=skipped_rows,
            fallback_pdf=fallback_pdf,
        )

    return build_legacy_output(
        rows=rows,
        source_file=source_file,
        source_sheet=source_sheet,
        skipped_rows=skipped_rows,
        fallback_pdf=fallback_pdf,
    )


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Convertit le fichier Excel RMFP en JSON exploitable par le site statique."
    )
    parser.add_argument(
        "input_xlsx",
        nargs="?",
        default="data/Correspondance RMFP.xlsx",
        help="Chemin vers le fichier Excel source (defaut: data/Correspondance RMFP.xlsx).",
    )
    parser.add_argument(
        "output_json",
        nargs="?",
        default="data/rmfp-data.json",
        help="Chemin de sortie du JSON genere (defaut: data/rmfp-data.json).",
    )
    parser.add_argument(
        "--fallback-pdf",
        default=FALLBACK_PDF,
        help=f"PDF de secours utilise si la colonne file_pdf est vide (defaut: {FALLBACK_PDF}).",
    )
    args = parser.parse_args()

    input_path = Path(args.input_xlsx)
    output_path = Path(args.output_json)

    if not input_path.exists():
        print(f"[ERREUR] Fichier introuvable : {input_path}", file=sys.stderr)
        return 1

    try:
        rows, skipped_rows, layout = read_rows(input_path)
        payload = build_output(
            rows=rows,
            source_file=input_path.name,
            source_sheet=layout["sheet_name"],
            source_format=layout["format"],
            skipped_rows=skipped_rows,
            fallback_pdf=args.fallback_pdf,
        )
        output_path.parent.mkdir(parents=True, exist_ok=True)
        output_path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    except Exception as exc:
        print(f"[ERREUR] {exc}", file=sys.stderr)
        return 1

    print(
        f"[OK] JSON genere : {output_path} | "
        f"{payload['meta']['total_records']} enregistrement(s), "
        f"{payload['meta']['skipped_rows']} ligne(s) ignoree(s)."
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
