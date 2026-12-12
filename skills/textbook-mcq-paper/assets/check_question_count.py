# -*- coding: utf-8 -*-
"""check_question_count.py - exam paper question-count hard gate.

Usage:
    python3 check_question_count.py <content.txt> --expect 16

Exit codes:
    0  question count matches and every block has the required fields
    1  count mismatch or missing/invalid field -> STOP, do not generate or deliver
    2  unreadable input / bad arguments
"""
import argparse
import re
import sys
from pathlib import Path

REQUIRED = ("stem", "a", "b", "c", "d", "ans")
INLINE = re.compile(r"(?:(?<=\s)|^)([abcd])=(.*?)(?=\s+[abcd]=|$)")


def parse_blocks(path):
    """Return (blocks, errors). Each block is dict field -> (value, line_no)."""
    blocks = []
    current = None
    errors = []
    try:
        raw = path.read_bytes()
    except OSError as exc:
        return [], ["cannot read %s: %s" % (path, exc)]
    text = raw.decode("utf-8-sig", errors="replace")
    for lineno, line in enumerate(text.replace("\r\n", "\n").replace("\r", "\n").split("\n"), 1):
        stripped = line.strip()
        if not stripped or stripped.startswith("#"):
            continue
        if stripped == "@Q":
            current = {}
            blocks.append(current)
            continue
        if stripped == "@MING":
            current = None
            continue
        if current is None:
            continue
        # inline form: a=... b=... c=... d=...
        if re.match(r"^[abcd]=", stripped) and len(INLINE.findall(stripped)) > 1:
            for key, value in INLINE.findall(stripped):
                current.setdefault(key.lower(), (value.strip(), lineno))
            continue
        m = re.match(r"^([A-Za-z]+)=(.*)$", stripped)
        if m:
            current.setdefault(m.group(1).lower(), (m.group(2).strip(), lineno))
    return blocks, errors


def main(argv=None):
    parser = argparse.ArgumentParser(description="16-question hard gate for textbook-mcq-paper")
    parser.add_argument("content", help="path to content.txt")
    parser.add_argument("--expect", type=int, default=16, help="required question count (default 16)")
    args = parser.parse_args(argv)

    path = Path(args.content)
    if not path.is_file():
        print("HARD STOP: content file not found: %s" % path, file=sys.stderr)
        return 2

    blocks, errors = parse_blocks(path)
    count = len(blocks)
    if count != args.expect:
        errors.append("question count %d != required %d (@Q blocks, @MING excluded)" % (count, args.expect))

    for idx, block in enumerate(blocks, 1):
        missing = [f for f in REQUIRED if f not in block or not block[f][0]]
        if missing:
            errors.append("question #%d missing required field(s): %s" % (idx, ", ".join(missing)))
        ans = block.get("ans", ("", 0))[0]
        if ans and ans.upper() not in ("A", "B", "C", "D"):
            errors.append("question #%d has invalid answer '%s' (expected A/B/C/D)" % (idx, ans))

    if errors:
        print("HARD STOP: %s" % path)
        for err in errors:
            print("  - %s" % err)
        print("Fix content.txt and rerun this gate before generating or delivering the paper.")
        return 1

    print("OK: questions=%d (expected=%d), fields complete" % (count, args.expect))
    return 0


if __name__ == "__main__":
    sys.exit(main())
