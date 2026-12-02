#!/usr/bin/env python3
"""
Writes android/app/src/main/assets/www/depth-light.css: the light version of every colour that style.css,
controls.css and appearance.css hard-code for a dark background, scoped to html.depth-light.

The panel was designed dark only: hundreds of rules use white at low opacity for fills and lines, pale tints for
coloured text, and near-black for bubbles and shadows. Depth's light theme needs the same rules with colours that
read on pale glass. Patching them by hand would drift every time upstream changes style.css, so this script derives
them. Run it again after pulling upstream changes:

    python3 tools/make-depth-light.py

Only the declarations whose colours change are written, each under its original selector with html.depth-light in
front, inside the same @media / @supports / @container blocks. Keyframes and font faces are left alone.
"""
import colorsys
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
WWW = ROOT / 'android' / 'app' / 'src' / 'main' / 'assets' / 'www'
SOURCES = ['style.css', 'controls.css', 'appearance.css']
OUT = WWW / 'depth-light.css'

INK = (17, 20, 26)          # the light theme's text colour
LIGHT_TEXT = '#f6f7f9'      # text that sat on a pale button (dark text there) becomes light on the ink button

TEXT_PROPS = {'color', 'fill', 'stroke', 'caret-color', 'outline-color', 'text-decoration-color', '-webkit-text-fill-color'}
LINE_PROPS = {'border', 'border-color', 'border-top', 'border-right', 'border-bottom', 'border-left', 'border-top-color',
              'border-right-color', 'border-bottom-color', 'border-left-color', 'border-inline-start', 'border-inline-end',
              'border-block-start', 'border-block-end', 'outline', 'column-rule'}
FILL_PROPS = {'background', 'background-color', 'background-image'}
SHADOW_PROPS = {'box-shadow'}

COLOR_RE = re.compile(r'rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*([\d.]+%?)\s*)?\)|#([0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})\b|\bwhite\b')


def parse(m):
    if m.group(0).lower() == 'white':
        return 255, 255, 255, 1.0
    if m.group(5):
        h = m.group(5)
        if len(h) in (3, 4):
            h = ''.join(c * 2 for c in h)
        r, g, b = (int(h[i:i + 2], 16) for i in (0, 2, 4))
        a = int(h[6:8], 16) / 255 if len(h) == 8 else 1.0
        return r, g, b, a
    a = m.group(4)
    a = 1.0 if a is None else (float(a[:-1]) / 100 if a.endswith('%') else float(a))
    return int(m.group(1)), int(m.group(2)), int(m.group(3)), a


def fmt(r, g, b, a):
    a = round(max(0.0, min(1.0, a)), 3)
    if a >= 1:
        return '#%02x%02x%02x' % (round(r), round(g), round(b))
    return 'rgba(%d, %d, %d, %s)' % (round(r), round(g), round(b), ('%g' % a))


def hls(r, g, b):
    return colorsys.rgb_to_hls(r / 255, g / 255, b / 255)


def from_hls(h, l, s, a):
    r, g, b = colorsys.hls_to_rgb(h, max(0, min(1, l)), max(0, min(1, s)))
    return fmt(r * 255, g * 255, b * 255, a)


def convert(prop, r, g, b, a):
    """The light-theme colour for one colour in one property, or None to keep it."""
    h, l, s = hls(r, g, b)
    white_ish = l >= 0.9 and s <= 0.25
    black_ish = l <= 0.1
    if prop in SHADOW_PROPS:
        if white_ish:
            return None                                   # a lit rim or sheen reads on light glass too
        if black_ish or l < 0.25:
            return fmt(30, 40, 60, a * 0.45)              # shadows: lighter and slightly cool
        return None
    if prop in TEXT_PROPS:
        if white_ish:
            return fmt(*INK, a)                           # white text → ink at the same strength
        if black_ish:
            return LIGHT_TEXT if a >= 0.6 else None       # dark text on a pale button: the button turns ink
        if l >= 0.62:                                     # pale tint of a hue (e.g. #fca5a5) → its deep shade
            return from_hls(h, 0.38 if s > 0.15 else 0.28, min(s, 0.72), a)
        if l > 0.5 and s > 0.2:                           # mid accents keep their hue, a little deeper for contrast
            return from_hls(h, 0.42, min(s, 0.8), a)
        return None
    if prop in LINE_PROPS:
        if white_ish:
            return fmt(*INK, min(1, a * 0.9))
        if black_ish and a < 1:
            return fmt(*INK, a * 0.35)
        return None
    if prop in FILL_PROPS:
        if white_ish:
            return fmt(*INK, a * 0.85) if a < 0.6 else None   # faint white fills → faint ink; solid white stays
        if black_ish or (l < 0.16 and s < 0.5):
            return fmt(255, 255, 255, max(0.72, a * 0.9))     # dark bubbles and panels → pale glass
        return None
    return None


def convert_value(prop, value):
    changed = False

    def sub(m):
        nonlocal changed
        new = convert(prop, *parse(m))
        if new is None:
            return m.group(0)
        changed = True
        return new
    out = COLOR_RE.sub(sub, value)
    if prop == 'text-shadow':
        # dark halos behind text help on dark cards and smudge on light ones
        if COLOR_RE.search(value):
            return 'none', True
    return out, changed


# ---- a small CSS reader: blocks, rules and declarations (comments removed; strings and parentheses respected)
def strip_comments(css):
    return re.sub(r'/\*.*?\*/', '', css, flags=re.S)


def split_top(text, sep):
    parts, depth, cur, quote = [], 0, [], None
    for ch in text:
        if quote:
            cur.append(ch)
            if ch == quote:
                quote = None
            continue
        if ch in '"\'':
            quote = ch
        elif ch in '([':
            depth += 1
        elif ch in ')]':
            depth -= 1
        elif ch == sep and depth == 0:
            parts.append(''.join(cur))
            cur = []
            continue
        cur.append(ch)
    parts.append(''.join(cur))
    return parts


def blocks(css, i=0):
    """Yields (prelude, body) for each top-level block from position i, where body is the raw text between braces."""
    n = len(css)
    while i < n:
        j = css.find('{', i)
        if j < 0:
            return
        semi = css.find(';', i)
        if 0 <= semi < j and css[i:semi].strip().startswith('@'):   # @import / @charset
            i = semi + 1
            continue
        prelude = css[i:j].strip()
        depth, k, quote = 1, j + 1, None
        while k < n and depth:
            ch = css[k]
            if quote:
                if ch == quote:
                    quote = None
            elif ch in '"\'':
                quote = ch
            elif ch == '{':
                depth += 1
            elif ch == '}':
                depth -= 1
            k += 1
        yield prelude, css[j + 1:k - 1]
        i = k


def scope(selector):
    sel = selector.strip()
    if not sel:
        return sel
    if sel.startswith(':root'):
        return 'html.depth-light' + sel[5:]
    if sel.startswith('html'):
        return 'html.depth-light' + sel[4:]
    if sel.startswith('[dir'):
        return 'html.depth-light' + sel        # dir sits on <html>
    return 'html.depth-light ' + sel


def walk(css, indent=''):
    out = []
    for prelude, body in blocks(css):
        low = prelude.lower()
        if low.startswith(('@media', '@supports', '@container', '@layer')):
            inner = walk(body, indent + '  ')
            if inner:
                out.append(f'{indent}{prelude} {{\n' + '\n'.join(inner) + f'\n{indent}}}')
            continue
        if low.startswith('@'):
            continue                                  # keyframes, font faces, properties
        decls = []
        for d in split_top(body, ';'):
            if ':' not in d:
                continue
            prop, value = d.split(':', 1)
            prop = prop.strip().lower()
            if prop.startswith('--'):
                continue                              # custom properties: depth.css sets the theme's own
            value = value.strip()
            important = value.lower().endswith('!important')
            if important:
                value = value[:-len('!important')].rstrip()
            new, changed = convert_value(prop, value)
            if changed:
                decls.append(f'{prop}: {new}' + (' !important' if important else ''))
        if decls:
            sels = ', '.join(scope(s) for s in split_top(prelude, ','))
            out.append(f'{indent}{sels} {{ ' + '; '.join(decls) + '; }')
    return out


def main():
    parts = ['/* Generated by tools/make-depth-light.py from ' + ', '.join(SOURCES) + '. Do not edit: run the script again.\n'
             '   The light version of every colour those files hard-code for a dark background (see the script). */']
    total = 0
    for name in SOURCES:
        rules = walk(strip_comments((WWW / name).read_text(encoding='utf-8')))
        total += sum(r.count('{') - r.count('@') for r in rules)
        parts.append(f'\n/* ---- {name} */\n' + '\n'.join(rules))
    OUT.write_text('\n'.join(parts) + '\n', encoding='utf-8')
    print(f'{OUT.relative_to(ROOT)}: {total} rules')


if __name__ == '__main__':
    main()
