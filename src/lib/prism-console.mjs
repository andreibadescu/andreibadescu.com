// Prism grammar for ```console blocks: "$ " lines are commands (highlighted as bash), everything else is output,
// coloured the way kubecolor colours kubectl: table headers, healthy/warning/failing states, IPs, ages and numbers.
import Prism from 'prismjs';
import 'prismjs/components/prism-bash.js';

Prism.languages.console = {
  comment: { pattern: /^#.*$/m, greedy: true },
  command: {
    pattern: /^\$ .*(?:\\\n.*)*$/m,
    greedy: true,
    inside: {
      prompt: { pattern: /^\$/ },
      program: { pattern: /(^\$ (?:[A-Za-z_]\w*=\S*\s+)*)(?:sudo\s+)?[\w./-]+/, lookbehind: true },
      bash: { pattern: /[\s\S]+/, inside: Prism.languages.bash },
    },
  },
  header: { pattern: /^(?=.*[A-Z]{2})[A-Z][A-Z0-9 ()%/._:-]*[A-Z)]\s*$/m },
  'status-bad': /\b(?:Error|ERROR|Failed|FAILED|CrashLoopBackOff|ImagePullBackOff|ErrImagePull|OOMKilled|Evicted|NotReady|False|DROPPED|DENIED|denied|refused|BackendNotFound|violate|timed out|Operation not permitted|exit code [1-9]\d*|100% packet loss)\b/,
  'status-warn': /\b(?:Pending|Terminating|ContainerCreating|Paused|Unknown|Progressing|Warning|cordoned|retry|evicting|OutOfSync|Degraded)\b/,
  'status-good': /\b(?:Running|Ready|True|Healthy|Synced|Succeeded|Completed|Bound|Active|OK|succeeded|forwarded|ALLOWED|ESTAB|LISTEN|Accepted|PONG|200)\b/,
  ip: /\b\d{1,3}(?:\.\d{1,3}){3}(?:\/\d+)?(?::\d+)?\b|\[::1?\](?::\d+)?|(?<![\w:])::1\b/,
  age: /\b\d+(?:\.\d+)?(?:ms|[smhd])(?:\d+[smh])?\b/,
  number: /\b\d+(?:\.\d+)?\b/,
};
Prism.languages['shell-session'] = Prism.languages.console;
