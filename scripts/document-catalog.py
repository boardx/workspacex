"""Generate a searchable HTML catalog of Git-tracked project documents."""

import argparse
from collections import Counter
from html import escape
from pathlib import Path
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
    counts = Counter(map(classify, paths))
    options = "".join(f"<option>{escape(label)}</option>" for label in counts)
    sections = []
    for label, count in counts.items():
        rows = "".join(
            f'<li><a href="{escape((root / path).as_uri(), quote=True)}">{escape(path)}</a></li>'
            for path in paths if classify(path) == label
        )
        sections.append(f'<section data-category="{escape(label)}"><h2>{escape(label)} · {count}</h2><ul>{rows}</ul></section>')
        print(f"{count:5} {label}")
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
        + """</select></label><label>路径搜索 <input id="query" type="search"></label>
<p id="count" aria-live="polite"></p>"""
        + "".join(sections)
        + """<script>
const category = document.getElementById('category');
const query = document.getElementById('query');
const sections = [...document.querySelectorAll('section')];
function filter() {
  let total = 0;
  const term = query.value.trim().toLowerCase();
  for (const section of sections) {
    let matches = 0;
    const categoryMatches = !category.value || section.dataset.category === category.value;
    for (const row of section.querySelectorAll('li')) {
      row.hidden = !categoryMatches || !row.textContent.toLowerCase().includes(term);
      if (!row.hidden) matches++;
    }
    section.hidden = matches === 0;
    total += matches;
  }
  document.getElementById('count').textContent = total + ' 份文档';
}
category.addEventListener('change', filter);
query.addEventListener('input', filter);
filter();
</script></html>""",
        encoding="utf-8",
    )
    print(f"{len(paths):5} total")


if __name__ == "__main__":
    main()
