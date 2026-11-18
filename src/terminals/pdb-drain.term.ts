import { defineTerminal } from './engine';

// Generated from the lab recording by media/terminals/to-steppers.py; the output is real.
export default defineTerminal({
  id: "pdb-drain",
  title: "kind-devlog · shop",
  caption: "Recorded in my lab: a single-replica Redis with minAvailable: 1.",
  steps: [
    {
      cmd: "kubectl -n shop get pdb",
      out: ["NAME    MIN AVAILABLE   MAX UNAVAILABLE   ALLOWED DISRUPTIONS   AGE", "redis   1               N/A               0                     5h55m"],
      title: "Check the budget",
      caption: "One replica and minAvailable: 1, so ALLOWED DISRUPTIONS is 0 before anything happens.",
    },
    {
      cmd: "kubectl drain $NODE --ignore-daemonsets --delete-emptydir-data --pod-selector=app=redis --timeout=15s",
      out: ["node/devlog-worker2 cordoned", "evicting pod shop/redis-5d85cc97f8-787lv", "error when evicting pods/\"redis-5d85cc97f8-787lv\" -n \"shop\" (will retry after 5s): Cannot evict pod as it would violate the pod's disruption budget.", "evicting pod shop/redis-5d85cc97f8-787lv", "error when evicting pods/\"redis-5d85cc97f8-787lv\" -n \"shop\" (will retry after 5s): Cannot evict pod as it would violate the pod's disruption budget.", "evicting pod shop/redis-5d85cc97f8-787lv", "error when evicting pods/\"redis-5d85cc97f8-787lv\" -n \"shop\" (will retry after 5s): Cannot evict pod as it would violate the pod's disruption budget.", "evicting pod shop/redis-5d85cc97f8-787lv", "There are pending pods in node \"devlog-worker2\" when an error occurred: error when evicting pods/\"redis-5d85cc97f8-787lv\" -n \"shop\": global timeout reached: 15s", "pod/redis-5d85cc97f8-787lv", "error: unable to drain node \"devlog-worker2\" due to error: error when evicting", "pods/\"redis-5d85cc97f8-787lv\" -n \"shop\": global timeout reached: 15s, continuing command...", "There are pending nodes to be drained:", " devlog-worker2", "error when evicting pods/\"redis-5d85cc97f8-787lv\" -n \"shop\": global timeout reached: 15s"],
      title: "Drain the node",
      caption: "The node is cordoned, then every eviction is refused with the PodDisruptionBudget error and retried every 5 seconds until the 15-second timeout. That is the single-replica trap.",
    },
  ],
});
