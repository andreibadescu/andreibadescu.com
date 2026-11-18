#!/usr/bin/env python3
"""Puts lab screenshots (src/content/devlog/images/*.png) into posts, idempotently (<!-- screenshot:name --> markers)."""
import html
import pathlib
import re

POSTS = pathlib.Path(__file__).resolve().parents[2] / 'src/content/devlog'
E = [
    ('hubble-ui-service-map', 'cilium-in-practice', 'Debugging with Hubble', 'Hubble UI showing the shop namespace service map and a live flow table',
     "Hubble UI in my lab: the shop namespace's service map, built from real flows (frontend → api → redis). The toolbox's probes to ports 81 and 5432 leave the cluster as \"world\", and the table underneath lists each flow with its verdict."),
    ('grafana-namespace-pods', 'observability-in-practice', 'Dashboards: a hierarchy, not a wall', 'Grafana dashboard with CPU and memory usage per pod in the shop namespace',
     "kube-prometheus-stack's Compute Resources / Namespace (Pods) dashboard for my lab's shop namespace. The top row says No data because the demo pods set no requests or limits, which is a finding in itself."),
    ('argocd-guestbook', 'cluster-api', "A new cluster isn't useful until it has add-ons", 'Argo CD application tree for the guestbook example, Synced and Healthy',
     'Argo CD in my lab syncing the guestbook example: Synced and Healthy, with the Service, Deployment, ReplicaSet and Pod it manages.'),
    ('argo-rollouts-dashboard', 'canary-deployments-argo-rollouts-part-2', 'Operating it', 'Argo Rollouts dashboard showing a canary paused at its first step',
     'The Argo Rollouts dashboard in my lab, with the same canary paused at step 1: the stable and canary revisions, the steps, and buttons to promote or abort.'),
]

for name, slug, heading, alt, caption in E:
    if not (POSTS / 'images' / f'{name}.png').exists():
        print('skip (no image)', name)
        continue
    post = POSTS / f'{slug}.md'
    text = re.sub(rf'<!-- screenshot:{name} -->.*?<!-- /screenshot:{name} -->\n?', '', post.read_text(), flags=re.S)
    block = f'<!-- screenshot:{name} -->\n\n![{alt}](./images/{name}.png)\n\n<p class="img-caption">{html.escape(caption, quote=False)}</p>\n\n<!-- /screenshot:{name} -->'
    lines = text.split('\n')
    i = next(k for k, l in enumerate(lines) if l.startswith('#') and l.lstrip('#').strip() == heading)
    # after the heading's first paragraph, and after a recording that directly follows it
    j = i + 1
    while lines[j].strip() == '':
        j += 1
    while j < len(lines) and lines[j].strip() != '':
        j += 1
    k = j
    while k < len(lines) and lines[k].strip() == '':
        k += 1
    if k < len(lines) and lines[k].startswith('<!-- terminal:'):
        while not lines[k].startswith('<!-- /terminal:'):
            k += 1
        j = k + 1
    lines[j:j] = ['', block]
    post.write_text(re.sub(r'\n{3,}', '\n\n', '\n'.join(lines)))
    print(name, '→', slug)
