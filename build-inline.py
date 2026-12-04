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
paper = (dist / 'paper.js').read_text()

def data_uri(path, mime):
    return 'data:%s;base64,%s' % (mime, base64.b64encode(path.read_bytes()).decode())

# Smaller "-inline" WebP exports keep the single file light; the hosted site uses the full-size ones.
for name in ['journey', 'kitchen', 'stickers']:
    uri = data_uri(dist / 'assets' / (name + '-inline.webp'), 'image/webp')
    css = css.replace('assets/' + name + '.webp', uri)
    app = app.replace('assets/' + name + '.webp', uri)
for name in ['noto-hebrew', 'noto-serif-hebrew']:
    css = css.replace('assets/' + name + '.woff', data_uri(dist / 'assets' / (name + '.woff'), 'font/woff'))
css = css.replace('assets/paper-grain.png', data_uri(dist / 'assets' / 'paper-grain.png', 'image/png'))

html = html.replace('<link rel="stylesheet" href="style.css">', '<style>\n' + css + '\n</style>')
html = html.replace('<script src="paper.js"></script>', '<script>\n' + paper + '\n</script>')
html = html.replace('<script src="app.js"></script>', '<script>\n' + app + '\n</script>')

out = root / 'build' / 'daytripping-single-file.html'
out.parent.mkdir(exist_ok=True)
out.write_text(html)
assert 'assets/' not in html and '<script src=' not in html and 'href="style.css"' not in html
print('%s — %d bytes' % (out, out.stat().st_size))
