#!/usr/bin/env python3
"""
Rewrites YAML flow mappings ({ key: value }) into block style, in ```yaml blocks of devlog posts and in
media/lab/*.yaml. Comments after a converted value are kept. Empty {} and [] and lists of plain scalars
(["a", "b"]) stay as they are. Usage: python3 scripts/yaml-block-style.py [--check]
"""
import pathlib
import re
import sys

ROOT = pathlib.Path(__file__).resolve().parents[1]


def parse(s, i=0):
    """Parse a flow value starting at s[i]; returns (value, next index). Scalars stay raw strings."""
    while s[i] == ' ':
        i += 1
    if s[i] in '{[':
        close = '}' if s[i] == '{' else ']'
        out = {} if s[i] == '{' else []
        i += 1
        while True:
            while s[i] in ' ,':
                i += 1
            if s[i] == close:
                return out, i + 1
            if close == '}':
                key, i = scalar(s, i, ':')
                i += 1  # skip ':'
                val, i = parse(s, i)
                out[key.strip()] = val
            else:
                val, i = parse(s, i)
                out.append(val)
    return scalar(s, i, ',}]')


def scalar(s, i, stops):
    j = i
    if s[i] in '"\'':
        q = s[i]
        j = i + 1
        while s[j] != q:
            j += 2 if s[j] == '\\' else 1
        j += 1
        return s[i:j], j
    while j < len(s) and s[j] not in stops:
        j += 1
    return s[i:j].strip(), j


def has_dict(v):
    return isinstance(v, dict) and v or isinstance(v, list) and any(has_dict(x) for x in v)


def inline(v):
    if isinstance(v, dict):
        return '{}'
    if isinstance(v, list):
        return '[' + ', '.join(inline(x) for x in v) + ']'
    return v


def pair(k, v, first, ind, out):
    if isinstance(v, dict) and v:
        out.append(f'{first}{k}:')
        children(v, ind + '  ', out)
    elif isinstance(v, list) and has_dict(v):
        out.append(f'{first}{k}:')
        for item in v:
            entry(item, ind + '  ', out)
    else:
        out.append(f'{first}{k}: {inline(v)}')


def children(d, ind, out):
    for k, v in d.items():
        pair(k, v, ind, ind, out)


def entry(item, ind, out):
    if isinstance(item, dict) and item:
        for n, (k, v) in enumerate(item.items()):
            pair(k, v, ind + ('- ' if n == 0 else '  '), ind + '  ', out)
    else:
        out.append(f'{ind}- {inline(item)}')


LINE = re.compile(r'^(?P<lead>\s*)(?P<dash>- )?(?:(?P<key>[^\s#{}\[\]][^:#]*?):\s+)?(?P<val>[{\[].*?)(?P<comment>\s+#.*)?$')


def convert_line(line):
    m = LINE.match(line)
    if not m or not re.search(r'\{\s*[^}\s]', m['val']):
        return [line]
    try:
        value, end = parse(m['val'])
    except (IndexError, KeyError):
        return [line]
    if m['val'][end:].strip() or not has_dict(value):
        return [line]
    lead, comment = m['lead'], (m['comment'] or '')
    out = []
    if m['key'] is None:  # "- { ... }" list item
        entry(value, lead, out)
    else:
        first = lead + (m['dash'] or '')
        base = lead + ('  ' if m['dash'] else '')
        pair(m['key'].strip(), value, first, base, out)
    out[0] += comment
    return out


def convert(text):
    return '\n'.join(l for line in text.split('\n') for l in convert_line(line))


check = '--check' in sys.argv
changed = []
for f in sorted((ROOT / 'src/content/devlog').glob('*.md')):
    s = f.read_text()
    new = re.sub(r'(```ya?ml\n)(.*?)(```)', lambda m: m[1] + convert(m[2]) + m[3], s, flags=re.S)
    if new != s:
        changed.append(f.name)
        if not check:
            f.write_text(new)
for f in sorted((ROOT / 'media/lab').glob('*.yaml')):
    s = f.read_text()
    new = convert(s)
    if new != s:
        changed.append(f'media/lab/{f.name}')
        if not check:
            f.write_text(new)
print(('would change: ' if check else 'changed: ') + (', '.join(changed) or 'nothing'))
sys.exit(1 if check and changed else 0)
