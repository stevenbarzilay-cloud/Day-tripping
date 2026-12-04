"""Build a single self-contained HTML file from dist/ (CSS, JS, fonts and images inlined).

Useful for opening the book from one file, or publishing a quick preview. The hosted
version stays the multi-file dist/ folder; both share exactly the same source.

    python3 build-inline.py            # writes build/daytripping-single-file.html
"""
from pathlib import Path
import base64

root = Path(__file__).resolve().parent
dist = root / 'dist'
html = (dist / 'index.html').read_text()
css = (dist / 'style.css').read_text()
app = (dist / 'app.js').read_text()
scripts = {name: (dist / (name + '.js')).read_text() for name in ['paper', 'geo', 'map', 'booklet']}

def data_uri(path, mime):
    return 'data:%s;base64,%s' % (mime, base64.b64encode(path.read_bytes()).decode())

# Smaller "-inline" WebP exports keep the single file light; the hosted site uses the full-size ones.
for name in ['journey', 'kitchen', 'stickers']:
    uri = data_uri(dist / 'assets' / (name + '-inline.webp'), 'image/webp')
    css = css.replace('assets/' + name + '.webp', uri)
    app = app.replace('assets/' + name + '.webp', uri)
# sticker pack 2: twelve standalone pictures; app.js builds each path from its file name, so hand it a lookup of smaller inline exports
pack2 = {}
for path in sorted((dist / 'assets' / 'stickers2').glob('*-inline.webp')):
    pack2[path.name[:-len('-inline.webp')]] = data_uri(path, 'image/webp')
import json
marker = "'assets/stickers2/' + file + '.webp'"
assert marker in app
app = app.replace(marker, 'STICKERS2_INLINE[file]')
assert '  const pack2 = [' in app
app = app.replace('  const pack2 = [', '  const STICKERS2_INLINE = %s;\n  const pack2 = [' % json.dumps(pack2), 1)
for name in ['noto-hebrew', 'noto-serif-hebrew']:
    css = css.replace('assets/' + name + '.woff', data_uri(dist / 'assets' / (name + '.woff'), 'font/woff'))
grain = data_uri(dist / 'assets' / 'paper-grain.png', 'image/png')
css = css.replace('assets/paper-grain.png', grain)
app = app.replace('assets/paper-grain.png', grain)

html = html.replace('<link rel="stylesheet" href="style.css">', '<style>\n' + css + '\n</style>')
for name, code in scripts.items():
    html = html.replace('<script src="%s.js"></script>' % name, '<script>\n' + code + '\n</script>')
# one file cannot install itself: leave out the manifest, icons and offline worker
import re
html = re.sub(r'  <link rel="(manifest|icon|apple-touch-icon)"[^>]*>\n', '', html)
html = re.sub(r'<script>\n  /\* Works offline.*?</script>\n', '', html, flags=re.S)
html = html.replace('<script src="app.js"></script>', '<script>\n' + app + '\n</script>')

out = root / 'build' / 'daytripping-single-file.html'
out.parent.mkdir(exist_ok=True)
out.write_text(html)
assert 'assets/' not in html and '<script src=' not in html and 'href="style.css"' not in html
print('%s — %d bytes' % (out, out.stat().st_size))
