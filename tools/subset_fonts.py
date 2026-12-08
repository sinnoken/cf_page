#!/usr/bin/env python3
"""Subset (抽字) the homepage fonts to the characters index.html actually uses.

Each font is published by Fontsource as many small WOFF2 files, one per unicode-range.
For every character the page needs, this finds the file that holds it, keeps only the
needed glyphs from each file, and merges them into one small WOFF2 per font in fonts/.

Run it again after adding or editing works on the homepage:

    npm i --prefix /tmp/fonts @fontsource/noto-serif-tc @fontsource/lxgw-wenkai-tc @fontsource/big-shoulders-display
    pip install fonttools brotli
    python3 tools/subset_fonts.py /tmp/fonts/node_modules/@fontsource

All three fonts are under the SIL Open Font License, which allows subsetting and self-hosting.
"""
import os, re, sys, tempfile
from fontTools import subset
from fontTools.merge import Merger
from fontTools.ttLib import TTFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FONTS = [  # (package, weight css, output file)
    ('noto-serif-tc', '900', 'noto-serif-tc-900.woff2'),          # titles
    ('lxgw-wenkai-tc', '400', 'lxgw-wenkai-tc-400.woff2'),        # body text
    ('lxgw-wenkai-tc', '700', 'lxgw-wenkai-tc-700.woff2'),        # buttons, labels
    ('big-shoulders-display', '700', 'big-shoulders-700.woff2'),  # edge codes, counter
    ('big-shoulders-display', '900', 'big-shoulders-900.woff2'),  # the name
]
EXTRA = '0123456789:/：，。、「」（）？！… ▸↑↓←→'  # glyphs the script builds at run time


def needed_chars():
    text = open(os.path.join(ROOT, 'index.html'), encoding='utf-8').read()
    return {c for c in text + EXTRA if c.isprintable() and c not in '\t'} | {' '}


def ranges(css_path):
    """[(woff2 path, set of code points)] from a Fontsource CSS file."""
    css = open(css_path, encoding='utf-8').read()
    out = []
    for block in re.findall(r'@font-face\s*{(.*?)}', css, re.S):
        url = re.search(r"url\(\./files/([^)]+?\.woff2)\)", block).group(1)
        cps = set()
        for part in re.search(r'unicode-range:\s*([^;]+);', block).group(1).split(','):
            part = part.strip()[2:]
            if '-' in part:
                a, b = part.split('-'); cps.update(range(int(a, 16), int(b, 16) + 1))
            else:
                cps.add(int(part, 16))
        out.append((os.path.join(os.path.dirname(css_path), 'files', url), cps))
    return out


def build(pkg_dir, weight, out_name, chars):
    want = {ord(c) for c in chars}
    pieces, tmp = [], tempfile.mkdtemp()
    for path, cps in ranges(os.path.join(pkg_dir, f'{weight}.css')):
        hit = want & cps
        if not hit:
            continue
        font = TTFont(path)
        opts = subset.Options(); opts.layout_features = ['*']; opts.name_IDs = ['*']; opts.notdef_outline = True
        sub = subset.Subsetter(opts); sub.populate(unicodes=hit); sub.subset(font)
        p = os.path.join(tmp, f'{len(pieces)}.ttf'); font.flavor = None; font.save(p); pieces.append(p)
        want -= hit
    if not pieces:
        raise SystemExit(f'{out_name}: no glyphs found')
    merged = Merger().merge(pieces) if len(pieces) > 1 else TTFont(pieces[0])
    merged.flavor = 'woff2'
    out = os.path.join(ROOT, 'fonts', out_name)
    os.makedirs(os.path.dirname(out), exist_ok=True)
    merged.save(out)
    missing = '' if 'big-shoulders' in out_name else ''.join(sorted(chr(c) for c in want if c > 0x2E80))  # the Latin font has no Chinese, by design
    print(f'{out_name}: {len(pieces)} pieces, {os.path.getsize(out) // 1024} KB' + (f', not in font: {missing}' if missing else ''))


if __name__ == '__main__':
    src = sys.argv[1] if len(sys.argv) > 1 else '/tmp/fonts/node_modules/@fontsource'
    chars = needed_chars()
    for pkg, weight, out in FONTS:
        build(os.path.join(src, pkg), weight, out, chars)
