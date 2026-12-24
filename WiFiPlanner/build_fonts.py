"""Build the two local UI subsets from google/fonts/ofl using fonttools + brotli."""
from pathlib import Path
import sys

from fontTools import subset
from fontTools.ttLib import TTFont

ROOT = Path(__file__).resolve().parent / "public"


def make_face(folder, original, family, chars):
    src = folder / original
    dst = ROOT / "fonts"
    dst.mkdir(exist_ok=True)
    font = TTFont(next(src.glob("*[[]*wght*].ttf")))
    options = subset.Options()
    options.name_IDs += [13, 14, 16, 17, 25]
    options.layout_features += ["tnum", "case", "zero"]
    sub = subset.Subsetter(options=options)
    sub.populate(text="".join(sorted(chars)))
    sub.subset(font)
    for record in font["name"].names:
        name = {1: family, 4: family, 6: family.replace(" ", "") + "-Regular",
                16: family, 25: family.replace(" ", "")}.get(record.nameID)
        if name:
            record.string = name.encode(record.getEncoding())
    font.flavor = "woff2"
    font.recalcTimestamp = False
    font.save(dst / (family.replace(" ", "-").lower() + ".woff2"))
    license_text = (src / "OFL.txt").read_text(encoding="utf-8")
    with (dst / (original + "-OFL.txt")).open("w", encoding="utf-8", newline="\n") as out:
        out.write("\n".join(s.rstrip() for s in license_text.splitlines()).rstrip() + "\n")
    print(family, len(font.getBestCmap()), "characters")


if __name__ == "__main__":
    ofl = Path(sys.argv[1])
    latin = {chr(n) for n in range(32, 256)} | set("⁻⁴μσ×°±÷−π≤≥≈℃²³⁰∆Δ·–—…←→↑↓↗")
    files = [p for p in ROOT.iterdir() if p.suffix in {".html", ".js", ".css"}]
    files += [ROOT / "samples/demo_office.json", ROOT.parent / "build_example.py"]
    text = set("".join(p.read_text(encoding="utf-8") for p in files))
    chinese = {c for c in text - latin if "\u3000" <= c <= "\uffef"}
    make_face(ofl, "inter", "Xinyu Latin", latin)
    make_face(ofl, "notosanssc", "Xinyu SC", chinese)
