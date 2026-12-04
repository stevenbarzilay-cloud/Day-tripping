from pathlib import Path
import base64
import re

root = Path(__file__).resolve().parent
dist = root / 'dist'
html = (dist / 'index.html').read_text()
css = (dist / 'style.css').read_text()
app = (dist / 'app.js').read_text()
paper = (dist / 'paper.js').read_text()

# The hosted and in-conversation versions share their actual application source.
# Only static asset URLs and host-specific printing differ.
for name in ['journey', 'kitchen', 'stickers']:
    payload = base64.b64encode((dist / 'assets' / (name + '-inline.webp')).read_bytes()).decode()
    data = 'data:image/webp;base64,' + payload
    css = css.replace('assets/' + name + '.webp', data)
    app = app.replace('assets/' + name + '.webp', data)
for name in ['noto-hebrew', 'noto-serif-hebrew']:
    payload = base64.b64encode((dist / 'assets' / (name + '.woff')).read_bytes()).decode()
    css = css.replace('assets/' + name + '.woff', 'data:font/woff;base64,' + payload)

# Scope the standalone document reset to the product, preserving the chat host.
css = css.replace('*{box-sizing:border-box}html,body{margin:0;background:#25392f}body{font-family:\'DT Sans\',Arial,sans-serif}', '#daytripping,#daytripping *{box-sizing:border-box}')
css = css.split('@media print')[0]
boundary = css.index('\n#daytripping{')
reset = re.sub(r'(?<![-\w.#])(?P<tag>button|input|textarea|select|a)(?=[,:{\[])', lambda m:'#daytripping '+m.group('tag'), css[:boundary])
css = reset + css[boundary:]
css += '\n#daytripping{position:relative;min-height:0}#daytripping .dt-overlay{position:absolute}#daytripping #dt-print{display:none}\n'

fragment = html[html.index('<div id="daytripping"'):html.index('</body>')]
fragment = fragment.replace('<script src="paper.js"></script>', '<script>\n'+paper+'\n</script>')
fragment = fragment.replace('<script src="app.js"></script>', '<script>\n'+app+'\n</script>')
fragment = '<style>\n'+css+'\n</style>\n'+fragment
out = Path('/workspace/daytripping-living-book.html')
out.write_text(fragment)
assert out.stat().st_size < 1_000_000, out.stat().st_size
assert '<!doctype' not in fragment.lower() and '<html' not in fragment.lower()
assert '<script src=' not in fragment and 'assets/' not in fragment
print(str(out) + ' — ' + str(out.stat().st_size) + ' bytes')
