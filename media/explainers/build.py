#!/usr/bin/env python3
"""
Builds the devlog's step-by-step explainers into their articles.

Each media/explainers/<name>.html file has three parts separated by lines containing only '---':
  1. headers:  target: <post slug>   after: <heading text>   label: <accessible description>
               [replace: <aria-label prefix of an older figure to remove>]
  2. the SVG scene (elements use data-from / data-to step numbers; packets use <animateMotion>)
  3. one step per line:  <duration ms>|<caption HTML>

The figure is wrapped in <!-- explainer:<name> --> markers, so running this again replaces it in place.
Usage: python3 media/explainers/build.py [name ...]
"""
import html
import pathlib
import re
import sys

ROOT = pathlib.Path(__file__).resolve().parents[2]
POSTS = ROOT / 'src/content/devlog'
HERE = pathlib.Path(__file__).resolve().parent


def figure(label, svg, steps):
    bars = ''.join('<span></span>' for _ in steps)
    items = '\n'.join(f'<li value="{i}" data-duration="{d}">{c}</li>' for i, (d, c) in enumerate(steps, 1))
    return (
        f'<figure class="explainer" data-explainer aria-label="{html.escape(label, quote=True)}">\n'
        f'<div class="ex-stage">\n{svg.strip().replace("<image href=", "<image data-href=")}\n</div>\n'
        '<div class="ex-bar" data-print-hide>\n'
        '<button type="button" class="ex-btn" data-ex="prev" aria-label="Previous step">‹</button>\n'
        '<button type="button" class="ex-btn ex-play" data-ex="play" aria-label="Play" aria-pressed="false"><span class="i-play">▶</span><span class="i-pause">❚❚</span></button>\n'
        '<button type="button" class="ex-btn" data-ex="next" aria-label="Next step">›</button>\n'
        f'<div class="ex-progress" aria-hidden="true">{bars}</div>\n'
        '</div>\n'
        f'<ol class="ex-steps">\n{items}\n</ol>\n'
        '</figure>'
    )


def build(path):
    head, svg, body = path.read_text().split('\n---\n')
    meta = dict(line.split(': ', 1) for line in head.strip().splitlines())
    steps = [tuple(line.split('|', 1)) for line in body.strip().splitlines() if line.strip()]
    if re.search(r'\n\s*\n', svg.strip()):
        sys.exit(f'{path.name}: blank lines inside the SVG would end the HTML block in Markdown')
    name = path.stem
    block = f'<!-- explainer:{name} -->\n{figure(meta["label"], svg, steps)}\n<!-- /explainer:{name} -->'
    post = POSTS / f'{meta["target"]}.md'
    text = post.read_text()
    marker = re.compile(rf'<!-- explainer:{name} -->.*?<!-- /explainer:{name} -->', re.S)
    if marker.search(text):
        text = marker.sub(lambda _: block, text)
    else:
        if 'replace' in meta:
            old = re.compile(r'<figure class="(?:flow|term)"[^>]*aria-label="' + re.escape(meta['replace']) + r'.*?</figure>\n?', re.S)
            text, n = old.subn('', text, count=1)
            if not n:
                sys.exit(f'{name}: nothing to replace matching "{meta["replace"]}"')
        lines = text.split('\n')
        try:
            i = next(k for k, l in enumerate(lines) if l.startswith('#') and l.lstrip('#').strip() == meta['after'])
        except StopIteration:
            sys.exit(f'{name}: heading not found: {meta["after"]}')
        j = i + 1
        while lines[j].strip() == '':
            j += 1
        while j < len(lines) and lines[j].strip() != '':
            j += 1
        lines[j:j] = ['', block]
        text = '\n'.join(lines)
    post.write_text(re.sub(r'\n{3,}', '\n\n', text))
    print(f'{name} → {meta["target"]} ({len(steps)} steps)')


names = sys.argv[1:] or sorted(p.stem for p in HERE.glob('*.html'))
for n in names:
    build(HERE / f'{n}.html')
