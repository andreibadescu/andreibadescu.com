import { defineSequence } from './engine';

// What happens when you run kubectl delete pod. Times are in seconds.
export default defineSequence({
  id: 'delete-pod',
  title: 'What happens when you delete a pod',
  duration: 15,
  lanes: [
    { id: 'kubectl', label: 'kubectl', sub: 'you', icon: 'user' },
    { id: 'api', label: 'API server', icon: 'control-plane' },
    { id: 'etcd', label: 'etcd', icon: 'etcd' },
    { id: 'eps', label: 'EndpointSlice', sub: 'controller', icon: 'ep' },
    { id: 'proxy', label: 'kube-proxy', sub: 'every node', icon: 'svc' },
    { id: 'kubelet', label: 'kubelet', sub: 'pod’s node', icon: 'node' },
    { id: 'ctr', label: 'container', sub: 'api-1', icon: 'pod' },
  ],
  messages: [
    { at: 0.4, from: 'kubectl', to: 'api', label: 'DELETE pod api-1' },
    { at: 1.3, from: 'api', to: 'etcd', label: 'set deletionTimestamp, grace 30s' },
    { at: 2.2, from: 'api', to: 'kubectl', label: '200 OK: Terminating', tone: 'reply' },
    { at: 3.6, from: 'api', to: 'kubelet', label: 'watch: api-1 is being deleted' },
    { at: 3.6, from: 'api', to: 'eps', label: 'watch: api-1 is being deleted' },
    { at: 4.7, from: 'eps', to: 'api', label: 'remove api-1 from the EndpointSlice' },
    { at: 5.8, from: 'api', to: 'proxy', label: 'watch: EndpointSlice changed' },
    { at: 7.0, from: 'kubelet', to: 'ctr', label: 'run preStop hook', tone: 'warn' },
    { at: 8.0, from: 'proxy', to: 'proxy', label: 'stop sending traffic to api-1', tone: 'good' },
    { at: 9.2, from: 'kubelet', to: 'ctr', label: 'SIGTERM', tone: 'warn' },
    { at: 10.8, from: 'ctr', to: 'kubelet', label: 'exited 0', tone: 'reply' },
    { at: 11.8, from: 'kubelet', to: 'api', label: 'pod stopped, volumes cleaned up' },
    { at: 12.9, from: 'api', to: 'etcd', label: 'delete the pod object' },
  ],
  chapters: [
    { at: 0, title: 'kubectl delete', caption: 'The API server only records the request: it sets a deletion timestamp and a grace period, and answers straight away. Nothing has stopped yet.' },
    { at: 3.5, title: 'Two things in parallel', caption: 'The kubelet and the EndpointSlice controller both learn about the deletion at the same moment, through their watches. Neither waits for the other.' },
    { at: 6.9, title: 'Race: preStop vs. kube-proxy', caption: 'kube-proxy on every node must hear about the EndpointSlice change before the container stops, or it keeps sending requests to a dead pod. The preStop hook buys that time.' },
    { at: 10.7, title: 'Gone', caption: 'The container exits, the kubelet reports back, and only then is the pod object removed from etcd.' },
  ],
});
