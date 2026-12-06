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
scripts = {name: (dist / (name + '.js')).read_text() for name in ['paper', 'geo', 'map', 'booklet', 'album-layout', 'food']}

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
# the painting the dish pictures follow (food.js), sent only with the family's own OpenAI key
ref = 'assets/style/kitchen-ref.webp'
assert ref in scripts['food']
scripts['food'] = scripts['food'].replace(ref, data_uri(dist / ref, 'image/webp'))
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
# a preview page cannot reach the map servers, the location, the camera or the recipe sources: say so once, and where they do work
note = ('<div class="dt-preview-note" role="note">תצוגה מקדימה בלבד: כאן המפות, המיקום, המצלמה, חיפוש המתכונים ושמירת ה־PDF חסומים (התצוגה של הספר המודפס עובדת). '
        'באפליקציה לאנדרואיד ובאתר הם עובדים.<button type="button" aria-label="סגירת ההערה">✕</button></div>\n'
        '<style>.dt-preview-note{position:fixed;inset-inline:12px;bottom:12px;z-index:60;max-width:520px;margin:0 auto;background:#33363fe8;color:#fbf6e8;'
        'font:14px/1.45 system-ui,sans-serif;padding-block:9px;padding-inline:14px 44px;border-radius:10px;box-shadow:0 4px 14px #0003}'
        '.dt-preview-note button{position:absolute;inset-inline-end:4px;top:3px;background:transparent;color:inherit;border:0;font-size:18px;min-width:40px;min-height:40px;cursor:pointer}</style>\n'
        '<script>document.querySelector(".dt-preview-note button").addEventListener("click",function(e){e.currentTarget.parentNode.remove()})</script>\n')
html = html.replace('</body>', note + '</body>', 1)

out = root / 'build' / 'daytripping-single-file.html'
out.parent.mkdir(exist_ok=True)
out.write_text(html)
assert 'assets/' not in html and '<script src=' not in html and 'href="style.css"' not in html
print('%s — %d bytes' % (out, out.stat().st_size))
