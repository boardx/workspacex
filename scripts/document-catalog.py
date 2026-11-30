"""Generate a searchable HTML catalog of Git-tracked project documents."""

import argparse
from collections import Counter
from hashlib import sha256
from html import escape
from pathlib import Path
import re
import subprocess


FORMATS = {
    ".md", ".markdown", ".rst", ".adoc", ".txt", ".pdf", ".doc", ".docx",
    ".odt", ".rtf", ".ppt", ".pptx", ".odp", ".xls", ".xlsx", ".ods",
    ".csv", ".tsv", ".html",
}
CATEGORIES = (
    ("模块说明", ("docs/modules/",)),
    ("测试与验收", ("evidence/", "evals/", "tests/", "docs/evidence/", "docs/verification/", "docs/testing/")),
    ("需求、契约与阶段", ("requirements/", "phases/", "docs/requirements/", "docs/delivery/")),
    ("决策与架构", ("docs/adr/", "docs/architecture/")),
    ("设计、提案与研究", ("docs/design/", "docs/proposals/", "docs/research/", "docs/plans/", "docs/superpowers/", "docs/reports/")),
    ("部署与运维", ("deploy/", "docs/deployment/", "docs/operations/", "docs/runbooks/")),
    ("开发指南与手册", ("docs/development/", "docs/user-guides/", "docs/whiteboard/")),
    ("技能与工程规范", ("skills/", ".agents/", ".harness/", ".claude/", ".github/")),
    ("源码与工具说明", ("apps/", "packages/", "scripts/", "control-runtime/", "examples/")),
)


def classify(path):
    parts = path.split("/")
    if {"evidence", "verification", "fixtures", "tests", "evals"}.intersection(parts[:-1]):
        return "测试与验收"
    return next((label for label, prefixes in CATEGORIES if path.startswith(prefixes)), "项目入口与其他文档")



def disposition(path, category, body):
    if path.startswith("docs/modules/"):
        return "模块目录"
    if re.fullmatch(r"# [^\n]+\n\n[^\n]*\[[^\n]+\]\([^\n]*modules/[^\n]*\)[^\n]*", body.strip()):
        return "旧入口跳转"
    if Path(path).name in {"LICENSE", "NOTICE", "COPYING", "TRADEMARKS.md"}:
        return "法律与许可原件"
    if path.startswith("apps/home/") and (path.endswith(".html") or Path(path).name in {"robots.txt", "security.txt"}):
        return "网站运行资产"
    if path in {"README.md", "AGENTS.md", "CLAUDE.md", "SECURITY.md", "CONTRIBUTING.md"}:
        return "仓库固定入口"
    if path.startswith(("apps/web/e2e/", "apps/web/lib/mock/", ".superpowers/sdd/")):
        return "随原用途保留"
    if path == "docs/operations/cn-release-entry/linux-runtime-package.md":
        return "发布配方固定输入"
    if category in {"测试与验收", "需求、契约与阶段", "决策与架构", "设计、提案与研究", "技能与工程规范"}:
        return "随原用途保留"
    return "待复核"


def document_rows(root, paths):
    bodies = {path: (root / path).read_bytes() for path in paths}
    hashes = {path: sha256(body).hexdigest() for path, body in bodies.items()}
    copies = Counter(hashes.values())
    for path, body in bodies.items():
        category = classify(path)
        status = disposition(path, category, body.decode("utf-8", errors="replace") if path.endswith(".md") else "")
        digest = hashes[path]
        duplicate = f" · 重复组 {digest[:12]}" if copies[digest] > 1 else ""
        yield category, status, path, duplicate

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path, help="HTML output path")
    args = parser.parse_args()
    root = Path(__file__).resolve().parent.parent
    tracked = subprocess.check_output(["git", "ls-files", "-z"], cwd=root).decode().split("\0")
    paths = [
        path for path in tracked if path and (
            Path(path).suffix.lower() in FORMATS or
            Path(path).name in {"LICENSE", "NOTICE", "COPYING", "README"}
        )
    ]
    missing = [path for path in paths if not (root / path).is_file()]
    if missing:
        parser.error("missing tracked documents: " + ", ".join(missing))
    entries = list(document_rows(root, paths))
    counts = Counter(category for category, _, _, _ in entries)
    statuses = Counter(status for _, status, _, _ in entries)
    options = "".join(f"<option>{escape(label)}</option>" for label in counts)
    status_options = "".join(f"<option>{escape(status)}</option>" for status in statuses)
    sections = []
    for label, count in counts.items():
        rows = "".join(
            f'<li data-status="{escape(status)}"><a href="{escape((root / path).as_uri(), quote=True)}">'
            f'{escape(path)}</a> <small>{escape(status + duplicate)}</small></li>'
            for category, status, path, duplicate in entries if category == label
        )
        sections.append(f'<section data-category="{escape(label)}"><h2>{escape(label)} · {count}</h2><ul>{rows}</ul></section>')
        print(f"{count:5} {label}")
    for status, count in statuses.items():
        print(f"{count:5} {status}")
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(
        """<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>WorkspaceX 文档目录</title>
<style>body{font:16px/1.6 system-ui;margin:2rem auto;padding:0 1rem;max-width:76rem}
input,select{font:inherit;padding:.35rem;margin:.25rem}li{overflow-wrap:anywhere}
a{color:#1757a0}@media(prefers-color-scheme:dark){body{background:#16181d;color:#eee}a{color:#92c4ff}}</style>
<h1>WorkspaceX 文档目录</h1>
<label>类别 <select id="category"><option value="">全部</option>"""
        + options
        + """</select></label><label>处置 <select id="status"><option value="">全部</option>"""
        + status_options
        + """</select></label><label>路径或重复组搜索 <input id="query" type="search"></label>
<p id="count" aria-live="polite"></p>"""
        + "".join(sections)
        + """<script>
const category = document.getElementById('category');
const status = document.getElementById('status');
const query = document.getElementById('query');
const sections = [...document.querySelectorAll('section')];
function filter() {
  let total = 0;
  const term = query.value.trim().toLowerCase();
  for (const section of sections) {
    let matches = 0;
    const categoryMatches = !category.value || section.dataset.category === category.value;
    for (const row of section.querySelectorAll('li')) {
      row.hidden = !categoryMatches || (status.value && row.dataset.status !== status.value) || !row.textContent.toLowerCase().includes(term);
      if (!row.hidden) matches++;
    }
    section.hidden = matches === 0;
    total += matches;
  }
  document.getElementById('count').textContent = total + ' 份文档';
}
category.addEventListener('change', filter);
status.addEventListener('change', filter);
query.addEventListener('input', filter);
filter();
</script></html>""",
        encoding="utf-8",
    )
    print(f"{len(paths):5} total")


if __name__ == "__main__":
    main()
