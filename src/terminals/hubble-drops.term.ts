import { defineTerminal } from './engine';

// Generated from the lab recording by media/terminals/to-steppers.py; the output is real.
export default defineTerminal({
  id: "hubble-drops",
  title: "kind-devlog · shop",
  caption: "Recorded in my lab: a default-deny policy blocks the toolbox pod from reaching the api.",
  steps: [
    {
      cmd: "kubectl -n shop exec toolbox -- curl -s -m 3 http://api/ ; echo \"curl exit code: $?\"",
      out: ["command terminated with exit code 28", "curl exit code: 28"],
      title: "The request times out",
      caption: "curl gives up after 3 seconds (exit code 28): no answer at all, not a refusal. That usually means a policy is dropping packets.",
    },
    {
      cmd: "hubble observe -n shop --verdict DROPPED --last 3",
      out: ["Nov 18 16:57:10.831: shop/toolbox:34654 (ID:34730) <> shop/api-74cbf7b5c-cfstp:80 (ID:28215) Policy denied DROPPED (TCP Flags: SYN)", "Nov 18 16:57:11.855: shop/toolbox:34654 (ID:34730) <> shop/api-74cbf7b5c-cfstp:80 (ID:28215) policy-verdict:none INGRESS DENIED (TCP Flags: SYN)", "Nov 18 16:57:11.855: shop/toolbox:34654 (ID:34730) <> shop/api-74cbf7b5c-cfstp:80 (ID:28215) Policy denied DROPPED (TCP Flags: SYN)"],
      title: "Hubble shows why",
      caption: "Hubble names both sides by identity, the port and the verdict: Policy denied, DROPPED. The SYN never reached the api pod.",
    },
  ],
});
