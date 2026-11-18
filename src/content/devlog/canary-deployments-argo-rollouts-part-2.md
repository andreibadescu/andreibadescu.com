---
title: 'Canary deployments, part 2: Argo Rollouts with Gateway API and automated analysis'
description: 'A working Rollout: weighted traffic through an HTTPRoute, Prometheus analysis that aborts bad releases on its own, and how it fits with Argo CD.'
date: 2026-07-05
tags: ['Delivery', 'Argo', 'Kubernetes', 'Gateway API']
series:
  name: 'Canary deployments'
  part: 2
quiz:
  - q: "What does a Rollout's pause step without a duration do?"
    options:
      - "Aborts"
      - "Waits 30 seconds"
      - "Skips the step"
      - "Waits until someone (or something) promotes it"
    answer: 3
    why: "An indefinite pause holds the canary until a manual or automated promotion."
  - q: "What does an AnalysisRun failing do to the rollout?"
    options:
      - "Aborts it and shifts traffic back to stable"
      - "Deletes the stable ReplicaSet"
      - "Nothing"
      - "Promotes faster"
    answer: 0
    why: "Failed analysis aborts: weights go back to stable automatically."
  - q: "Which command shows the canary's current step and weights?"
    options:
      - "kubectl describe svc"
      - "kubectl argo rollouts get rollout <name>"
      - "kubectl get pods"
      - "kubectl top pods"
    answer: 1
    why: "The plugin shows status, step, set and actual weight, and the ReplicaSet tree."
---

In [part 1](/devlog/canary-deployments-part-1) I listed what a canary needs: real traffic splitting, metrics that compare canary with stable, changes that run side by side, and an automatic way back. Here's how I build it with **Argo Rollouts**.

Argo Rollouts replaces the Deployment with a `Rollout` resource. It has the same pod template, plus a strategy that says how to move traffic and when to stop.

## The pieces

- A **Rollout** instead of a Deployment.
- Two **Services**, `shop-stable` and `shop-canary`. Argo Rollouts points each one at the right ReplicaSet by injecting a pod-template-hash selector.
- An **HTTPRoute** (Gateway API) with both Services as weighted backends. Argo Rollouts changes the weights.
- An **AnalysisTemplate** that queries Prometheus and decides pass or fail.

Traffic routing to Gateway API is a plugin, so first tell the controller about it in the `argo-rollouts-config` ConfigMap:

```yaml
apiVersion: v1
kind: ConfigMap
metadata:
  name: argo-rollouts-config
  namespace: argo-rollouts
data:
  trafficRouterPlugins: |
    - name: "argoproj-labs/gatewayAPI"
      location: "https://github.com/argoproj-labs/rollouts-plugin-trafficrouter-gatewayapi/releases/download/<version>/gatewayapi-plugin-linux-amd64"
```

The controller's ServiceAccount also needs RBAC to `get`, `update` and `patch` HTTPRoutes in your namespaces. Forgetting that is the most common reason the weights never change.

## Services and route

```yaml
apiVersion: v1
kind: Service
metadata:
  name: shop-stable
  namespace: shop
spec:
  selector:
    app: shop
  ports:
    - port: 80
      targetPort: 8080
---
apiVersion: v1
kind: Service
metadata:
  name: shop-canary
  namespace: shop
spec:
  selector:
    app: shop
  ports:
    - port: 80
      targetPort: 8080
---
apiVersion: gateway.networking.k8s.io/v1
kind: HTTPRoute
metadata:
  name: shop
  namespace: shop
spec:
  parentRefs:
    - name: public
      namespace: gateway
  hostnames: ["shop.example.com"]
  rules:
    - backendRefs:
        - name: shop-stable
          port: 80
          weight: 100
        - name: shop-canary
          port: 80
          weight: 0
```

Both Services have the same selector on paper. During a rollout, Argo Rollouts adds `rollouts-pod-template-hash` to each selector so stable and canary really hit different pods.

## The Rollout

```yaml
apiVersion: argoproj.io/v1alpha1
kind: Rollout
metadata:
  name: shop
  namespace: shop
spec:
  replicas: 6
  revisionHistoryLimit: 3
  selector:
    matchLabels:
      app: shop
  template:
    metadata:
      labels:
        app: shop
    spec:
      containers:
        - name: shop
          image: registry.example.com/shop:1.8.0
          ports:
            - containerPort: 8080
          readinessProbe:
            httpGet:
              path: /ready
              port: 8080
  strategy:
    canary:
      stableService: shop-stable
      canaryService: shop-canary
      trafficRouting:
        plugins:
          argoproj-labs/gatewayAPI:
            httpRoute: shop
            namespace: shop
      analysis:
        templates:
          - templateName: shop-error-rate
        startingStep: 1
        args:
          - name: canary-hash
            valueFrom:
              podTemplateHashValue: Latest
      steps:
        - setWeight: 5
        - pause:
            duration: 5m
        - setWeight: 25
        - pause:
            duration: 10m
        - setWeight: 50
        - pause:
            duration: 10m
```

What happens when the image changes:

1. A new ReplicaSet starts. The canary Service points at it.
2. The HTTPRoute weights go to 95/5.
3. From step 1 onwards, the **background analysis** runs continuously.
4. Every pause, the weights go up. After the last step, the canary becomes stable and the old ReplicaSet scales down (after `scaleDownDelaySeconds`, 30 seconds by default, so in-flight requests finish).

If the analysis fails at any point, the Rollout **aborts**: weights go back to 100/0 on stable and the canary scales down. Nobody has to be awake.

## The analysis

```yaml
apiVersion: argoproj.io/v1alpha1
kind: AnalysisTemplate
metadata:
  name: shop-error-rate
  namespace: shop
spec:
  args:
    - name: canary-hash
  metrics:
    - name: error-rate
      interval: 1m
      failureLimit: 2
      successCondition: len(result) == 0 || isNaN(result[0]) || result[0] < 0.01
      provider:
        prometheus:
          address: http://prometheus.monitoring.svc:9090
          query: |
            sum(rate(http_requests_total{namespace="shop", rollouts_pod_template_hash="{{args.canary-hash}}", code=~"5.."}[2m]))
            /
            sum(rate(http_requests_total{namespace="shop", rollouts_pod_template_hash="{{args.canary-hash}}"}[2m]))
    - name: p99-latency
      interval: 1m
      failureLimit: 2
      successCondition: len(result) == 0 || isNaN(result[0]) || result[0] < 0.5
      provider:
        prometheus:
          address: http://prometheus.monitoring.svc:9090
          query: |
            histogram_quantile(0.99, sum by (le) (rate(http_request_duration_seconds_bucket{namespace="shop", rollouts_pod_template_hash="{{args.canary-hash}}"}[2m])))
```

Three details that took me a while:

- **The pod-template-hash label must reach Prometheus.** Your scrape config has to copy the pod label `rollouts-pod-template-hash` onto the series (with the Prometheus Operator, `podTargetLabels` on the ServiceMonitor or PodMonitor). Without it you're measuring stable and canary together.
- **Handle "no data".** At 5% traffic on a quiet service, the query can return nothing or `NaN`. Decide explicitly whether that's a pass. Above I treat it as a pass and rely on later steps with more traffic; for critical services I'd rather fail.
- **`failureLimit`** stops one noisy minute from killing a good release. Two consecutive bad measurements is my default.

For a stricter comparison, query the stable hash too (`podTemplateHashValue: Stable`) and fail if the canary's error rate is meaningfully higher than stable's, instead of using a fixed 1%.

## Testing in production before users see it

The Gateway API plugin supports header-based routes. With `managedRoutes` declared in the strategy, a `setHeaderRoute` step sends requests carrying a header (say `x-canary: always`) to the canary while weighted traffic is still at 0%. The team can click through the new version in production first.

## Operating it

The kubectl plugin is the day-to-day interface:

<!-- terminal:rollout-canary -->
<figure class="video">
<div class="video-scroll"><video data-autoplay muted loop playsinline controls preload="none" width="1280" height="1000" data-poster="/media/terminals/rollout-canary.jpg" aria-label="Terminal recording: Recorded in my lab: a new image starts the canary. Argo Rollouts pauses at step 1 with 20% weight: one canary pod next to the stable ReplicaSet."><source src="/media/terminals/rollout-canary.webm" type="video/webm"><source src="/media/terminals/rollout-canary.mp4" type="video/mp4"></video></div>
<details class="transcript"><summary>Transcript</summary><pre><code>$ kubectl argo rollouts set image shop shop=argoproj/rollouts-demo:yellow -n rollouts-demo
rollout "shop" image updated
$ kubectl argo rollouts get rollout shop -n rollouts-demo | head -32
Name:            shop
Namespace:       rollouts-demo
Status:          ॥ Paused
Message:         CanaryPauseStep
Strategy:        Canary
  Step:          1/6
  SetWeight:     20
  ActualWeight:  20
Images:          argoproj/rollouts-demo:blue (stable)
                 argoproj/rollouts-demo:yellow (canary)
Replicas:
  Desired:       5
  Current:       5
  Updated:       1
  Ready:         5
  Available:     5
&#10;NAME                              KIND        STATUS     AGE   INFO
⟳ shop                            Rollout     ॥ Paused   169m
├──# revision:6
│  └──⧉ shop-664c684d96           ReplicaSet  ✔ Healthy  157m  canary
│     └──□ shop-664c684d96-kjxrk  Pod         ✔ Running  13s   ready:1/1
└──# revision:5
   └──⧉ shop-645d6f7596           ReplicaSet  ✔ Healthy  169m  stable
      ├──□ shop-645d6f7596-bt4vk  Pod         ✔ Running  169m  ready:1/1</code></pre></details>
<figcaption>Recorded in my lab: a new image starts the canary. Argo Rollouts pauses at step 1 with 20% weight: one canary pod next to the stable ReplicaSet.</figcaption>
</figure>
<!-- /terminal:rollout-canary -->

<!-- screenshot:argo-rollouts-dashboard -->

![Argo Rollouts dashboard showing a canary paused at its first step](./images/argo-rollouts-dashboard.png)

<p class="img-caption">The Argo Rollouts dashboard in my lab, with the same canary paused at step 1: the stable and canary revisions, the steps, and buttons to promote or abort.</p>

<!-- /screenshot:argo-rollouts-dashboard -->

```console
$ kubectl argo rollouts get rollout shop -n shop --watch
$ kubectl argo rollouts promote shop -n shop       # skip the current pause
$ kubectl argo rollouts abort shop -n shop         # back to stable now
$ kubectl argo rollouts retry rollout shop -n shop # try the same version again
```

## With Argo CD

Argo CD understands Rollout health, so a paused canary shows as "Suspended" and an aborted one as "Degraded". One thing to know: after an abort, Git still says the new image is desired. The cluster is safe on stable, but the app is out of sync until you revert the commit or push a fix. I treat "Degraded Rollout" as an alert that someone needs to fix Git, not a state to leave around.

## Migrating an existing Deployment

You don't need to rewrite manifests on day one. A Rollout can reference an existing Deployment with `workloadRef` and `scaleDown: progressively`, which moves pods across gradually. Once it works, move the template into the Rollout and delete the Deployment.

## The short version

- Rollout plus two Services plus an HTTPRoute, with the Gateway API plugin moving weights.
- Background analysis from the first step, queried per pod-template-hash.
- Abort sends traffic back to stable without a human, then fix Git.
- Header routes let you test in production at 0% user traffic.
