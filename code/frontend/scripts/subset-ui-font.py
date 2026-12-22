"""Optional regeneration with fonttools and brotli. The original variable font stays available."""
from pathlib import Path
from fontTools import subset
from fontTools.ttLib import TTFont

root = Path(__file__).resolve().parent.parent
fonts = root / "public/vendor/research-fonts"
ui = root / "src/components/research"
font = TTFont(fonts / "SourceHanSerifCN-VF.otf.woff2")
points = set(range(32, 127))
for part in ("account", "home"):
    for path in (ui / part).glob("*.ts*"):
        points.update(ord(c) for c in path.read_text("utf8") if ord(c) >= 128)
points.intersection_update(font.getBestCmap())
options = subset.Options()
options.name_IDs = ["*"]
options.name_languages = ["*"]
options.name_legacy = True
subsetter = subset.Subsetter(options)
subsetter.populate(unicodes=points)
subsetter.subset(font)
# OFL reserved name. Keep original copyright, attribution and license records.
for rec in font["name"].names:
    if rec.nameID in (1, 3, 4, 6, 16, 18, 21, 25):
        rec.string = ("OpenHaiSerifUI" if rec.nameID in (6, 25) else "OpenHai Serif UI").encode(rec.getEncoding())
if "CFF2" in font:
    font["CFF2"].cff.fontNames = ["OpenHaiSerifUI"]
font.flavor = "woff2"
font.save(fonts / "OpenHaiSerifUI.woff2")
print("UI glyph coverage:", len(points))
