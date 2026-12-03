"""Build the offline research PDF font from the shipped CJK and Noto symbol faces."""
import sys
from tempfile import TemporaryDirectory
from pathlib import Path
from fontTools import subset
from fontTools.merge import Merger
from fontTools.ttLib import TTFont

primary, latin, symbols, output = sys.argv[1:]
with TemporaryDirectory() as tmp:
    files = []
    assigned = set()
    for index, path in enumerate([primary, latin, symbols]):
        font = TTFont(path)
        supported = set(font.getBestCmap())
        options = subset.Options()
        options.drop_tables += ["GSUB", "GPOS", "GDEF", "BASE"]
        selected = subset.Subsetter(options=options)
        selected.populate(unicodes=supported - assigned)
        selected.subset(font)
        assigned.update(supported)
        name = str(Path(tmp) / f"{index}.ttf")
        font.save(name)
        files.append(name)
    merged = Merger().merge(files)
    for char in "赣⚽「」“”—":
        assert ord(char) in merged.getBestCmap(), f"Missing glyph U+{ord(char):04X}"
    merged.save(output)
