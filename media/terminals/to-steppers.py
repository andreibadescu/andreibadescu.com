#!/usr/bin/env python3
"""
Turns recorded lab sessions (media/terminals/out/<name>.final.txt, real output) into terminal stepper data:
src/terminals/<name>.term.ts. Titles default to the command; write the captions by hand afterwards.
Usage: python3 media/terminals/to-steppers.py <name> [<name> ...]
"""
import json
import pathlib
import re
import sys

ROOT = pathlib.Path(__file__).resolve().parents[2]
NOISE = re.compile(r"^(if it is still running$|Targeting container|Defaulting debug|All commands and output|If you don't see|Session ended|.* -c debugger-)")

for name in sys.argv[1:]:
    lines = (ROOT / f'media/terminals/out/{name}.final.txt').read_text().rstrip('\n').split('\n')
    steps = []
    for line in lines:
        if line.startswith('$ '):
            steps.append({'cmd': line[2:], 'out': []})
        elif steps and not NOISE.match(line):
            steps[-1]['out'].append(line.rstrip())
    out = [f"import {{ defineTerminal }} from './engine';", '', '// Generated from the lab recording by media/terminals/to-steppers.py; the output is real.', 'export default defineTerminal({',
           f"  id: {json.dumps(name)},", "  title: 'lab · zsh',", "  caption: '',", '  steps: [']
    for s in steps:
        title = ' '.join(s['cmd'].split()[:3])
        out.append('    {')
        out.append(f"      cmd: {json.dumps(s['cmd'])},")
        out.append('      out: [' + ', '.join(json.dumps(l) for l in s['out']) + '],')
        out.append(f"      title: {json.dumps(title)},")
        out.append("      caption: '',")
        out.append('    },')
    out += ['  ],', '});', '']
    dest = ROOT / f'src/terminals/{name}.term.ts'
    dest.write_text('\n'.join(out))
    print(f'{dest.relative_to(ROOT)}: {len(steps)} steps')
