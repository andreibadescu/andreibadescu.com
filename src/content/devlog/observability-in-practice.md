---
title: 'Observability in practice: metrics, logs and traces that actually answer questions'
description: 'A field guide to observability on Kubernetes: what each signal is for, RED and USE, Prometheus without cardinality explosions, structured logs, tracing, alerts worth a page and a sane bill.'
date: 2026-07-02
tags: ['Observability', 'Reliability', 'Kubernetes']
quiz:
  - q: "Which recipe fits a request-serving service?"
    options:
      - "RED: rate, errors, duration"
      - "SOLID"
      - "CRUD"
      - "USE"
    answer: 0
    why: "RED for services; USE for resources."
  - q: "Why are labels like user_id dangerous on metrics?"
    options:
      - "They slow logs"
      - "Prometheus rejects them"
      - "They leak data only"
      - "Each value creates a new time series: cardinality explodes"
    answer: 3
    why: "Unbounded labels multiply series and memory."
  - q: "What links a metric spike to an exact slow request?"
    options:
      - "Exemplars carrying trace IDs"
      - "Dashboards"
      - "Logs only"
      - "Alerts"
    answer: 0
    why: "Click the exemplar dot and open the trace."
---

Every team I've joined had monitoring. Dashboards, alerts, a log search. And still, in the middle of an incident, the most common sentence was "let me check something" followed by twenty minutes of grepping. Monitoring told us **that** something was wrong. It almost never told us **why**.

Observability is the property that closes that gap: being able to answer new questions about your system from the outside, without shipping new code to ask them. It's not a product you buy. It's a set of habits about what data you emit, how you shape it, and how you use it.

This is the long version of how I set it up on Kubernetes, and why.

## Monitoring vs observability

The distinction gets over-sold, but it's useful:

- **Monitoring** checks things you already know can break: is the disk full, is the pod running, is the error rate above 1%. Known unknowns.
- **Observability** lets you investigate things you didn't predict: why are requests from one client slow only on Tuesdays, why does one pod use twice the memory of its siblings. Unknown unknowns.

You need both. Monitoring is what pages you. Observability is what you use after the page.

## The signals, and what each one is actually good at

People talk about "the three pillars": metrics, logs and traces. I prefer to think about the **question** each signal answers best.

| Signal | Answers | Strength | Weakness |
| --- | --- | --- | --- |
| Metrics | How much, how often, how fast, right now and over time? | Cheap to store, fast to query, perfect for alerts and trends | Aggregated: you lose the individual request |
| Logs | What exactly happened in this event? | Full detail, free-form context | Expensive at volume, hard to aggregate unless structured |
| Traces | Where did this request spend its time, across services? | Shows causality and latency breakdown | Needs instrumentation and sampling decisions |
| Profiles | Which code is burning CPU or memory? | Line-level answers to "why is this slow or fat" | Newer, fewer backends; OpenTelemetry's profiles signal is still alpha |
| Events | What changed? | Deploys, scaling, config changes, Kubernetes events | Usually not collected at all |

The magic isn't in any one signal. It's in **moving between them**: an alert on a metric, a dashboard that narrows it to one route, an exemplar that jumps to a slow trace, the trace ID that finds the exact log lines. If you can do that in a minute, you have observability.

<figure class="flow" data-reveal aria-label="Telemetry flows from applications and the cluster through collectors into storage, then into dashboards and alerts">
<div class="flow-row">
<div class="flow-col">
<div class="flow-node">Applications<small>metrics · logs · traces</small></div>
<div class="flow-node">Kubernetes<small>kube-state-metrics · kubelet · events</small></div>
</div>
<div class="flow-edge" aria-hidden="true"><i></i><em>OTLP / scrape</em></div>
<div class="flow-node is-accent">Collectors<small>OpenTelemetry · Fluent Bit · Prometheus</small></div>
<div class="flow-edge" aria-hidden="true"><i></i><em>write</em></div>
<div class="flow-col">
<div class="flow-node">Metrics store<small>Prometheus · Mimir</small></div>
<div class="flow-node">Logs store<small>Elasticsearch · Loki</small></div>
<div class="flow-node">Traces store<small>Tempo · Jaeger</small></div>
</div>
<div class="flow-edge" aria-hidden="true"><i></i><em>query</em></div>
<div class="flow-col">
<div class="flow-node">Dashboards<small>Grafana</small></div>
<div class="flow-node">Alerts<small>Alertmanager → on-call</small></div>
</div>
</div>
<figcaption>The shape of almost every setup I build: emit, collect and enrich, store per signal, then query, alert and correlate.</figcaption>
</figure>

## Metrics: measure the right things first

There are three well-known recipes, and they fit together:

- **RED, for services**: **R**ate (requests per second), **E**rrors (failed requests per second), **D**uration (latency distribution). Every HTTP or gRPC service gets these three, no exceptions.
- **USE, for resources**: **U**tilisation (how busy), **S**aturation (how much work is queued), **E**rrors. CPU, memory, disk, network, connection pools, thread pools, queues.
- **The four golden signals** (from Google's SRE book): latency, traffic, errors, saturation. Essentially RED plus saturation.

If you instrument nothing else, instrument these. They answer "is it broken, for whom, and is it running out of something?"

### Counters, gauges and histograms

Prometheus has a small data model, and choosing the right type matters:

- **Counter**: only goes up (requests served, bytes sent, errors). You never graph a counter directly; you graph its `rate()`.
- **Gauge**: goes up and down (queue depth, memory in use, temperature).
- **Histogram**: counts observations into buckets (request duration). You can compute percentiles from it **after** aggregating across pods, which you can't do with averages or with summaries.

That last point is the one people miss. A p99 averaged across ten pods is a meaningless number. Aggregate the buckets first, then compute the quantile:

```promql
# Request rate per route
sum by (route) (rate(http_server_requests_total{job="api"}[5m]))

# Error ratio across the whole service
sum(rate(http_server_requests_total{job="api", code=~"5.."}[5m]))
/
sum(rate(http_server_requests_total{job="api"}[5m]))

# p99 latency across all pods, per route: aggregate buckets, then quantile
histogram_quantile(0.99,
  sum by (le, route) (rate(http_server_request_duration_seconds_bucket{job="api"}[5m])))
```

Choose histogram buckets around your SLO. If your latency target is 300 ms, make sure there are buckets at, say, 100, 200, 300 and 500 ms. Otherwise the quantile is interpolated across a huge bucket and the number lies. Newer Prometheus versions also support native histograms, which choose buckets automatically; if your stack supports them end to end, they remove this whole problem.

Expensive queries that dashboards run every few seconds become **recording rules**, precomputed series that are cheap to read:

```yaml
groups:
  - name: api-red
    interval: 30s
    rules:
      - record: route:http_requests:rate5m
        expr: sum by (route) (rate(http_server_requests_total{job="api"}[5m]))
      - record: route:http_request_duration_seconds:p99_5m
        expr: histogram_quantile(0.99, sum by (le, route) (rate(http_server_request_duration_seconds_bucket{job="api"}[5m])))
```

### Cardinality: the thing that will hurt you

Every unique combination of label values is a separate time series. Labels multiply:

```text
5 methods × 12 status codes × 40 routes × 300 pods = 720,000 series
```

That's for one metric. Now add a `user_id` label, or a raw `path` with IDs in it (`/orders/83721`), and you have a series per user or per order. Memory usage climbs, queries slow down, and eventually the metrics backend falls over, usually during an incident, when everyone is querying it.

Rules I enforce:

- **Labels must have a small, bounded set of values.** Route templates (`/orders/{id}`), not raw paths. Status code classes if you don't need exact codes.
- **IDs belong in logs and traces**, never in metric labels.
- **Watch the total**: `prometheus_tsdb_head_series` on Prometheus, or your vendor's equivalent. Alert when it jumps.
- **Drop what nobody uses.** Exporters emit hundreds of metrics; most dashboards use a few dozen. Dropping unused series at scrape time (or in the OpenTelemetry Collector) is the cheapest optimisation you'll ever make:

```yaml
metric_relabel_configs:
  - source_labels: [__name__]
    regex: "go_gc_.*|go_memstats_.*_bucket"
    action: drop
```

## Logs: structured or it didn't happen

A log line like `Order processing failed for customer` is useless at scale. You can't filter it, you can't aggregate it, and it doesn't say which order.

Every service I touch logs **JSON**, one event per line, to stdout, with a consistent set of fields:

```json
{
  "timestamp": "2026-07-02T09:14:03.512Z",
  "level": "error",
  "service": "orders-api",
  "version": "2.14.1",
  "message": "payment provider timeout",
  "order_id": "ord_83721",
  "provider": "stripe",
  "duration_ms": 10003,
  "trace_id": "4bf92f3577b34da6a3ce929d0e0e4736",
  "span_id": "00f067aa0ba902b7"
}
```

- `trace_id` and `span_id` are what turn logs from a haystack into a pointer. Most logging libraries can inject them automatically once tracing is set up.
- **Levels mean something**: `error` means someone may need to act, `warn` means degraded but handled, `info` is for business-relevant events, `debug` is off in production by default.
- **Never log secrets or personal data**: tokens, passwords, full card numbers, personal identifiers. Redact at the source, and again in the pipeline as a safety net.

### Getting logs off the cluster

On Kubernetes, containers write to stdout; the runtime writes that to files under `/var/log/pods`; a DaemonSet ships them. I've run EFK (Elasticsearch, Fluent Bit, Kibana) for years, and the OpenTelemetry Collector's `filelog` receiver does the same job if you want one agent for everything. (Where those files live is covered in [the paths that matter on a node](/devlog/kubernetes-paths-etc-vs-var-lib).)

The things that matter more than the tool:

- **Parse at the edge.** JSON parsing and Kubernetes metadata enrichment (namespace, pod, container, labels) happen in the agent, so the backend gets clean, structured records.
- **Index what you query.** Full-text indexing of every field is what makes log backends expensive. Index `service`, `level`, `trace_id` and a few business keys; leave the rest as stored fields.
- **Retention by value.** Error and audit logs for months; debug-level noise for days, if at all. Elasticsearch index lifecycle management (or your vendor's tiering) moves old data to cheap storage automatically.
- **Volume budgets per team.** One chatty service logging every request at `info` can cost more than the whole rest of the platform. Make volume visible per namespace.

## Traces: the request's point of view

A trace is the story of one request: a tree of **spans**, each with a start time, duration, attributes and status, linked across services by **context propagation**. When service A calls service B, it passes the trace context in a header (the W3C `traceparent` standard), so B's spans join the same trace.

What tracing gives you that nothing else does:

- **Where the time went.** A 2-second request is 1.8 seconds waiting on a database lock in service C, not slow code in service A.
- **What depends on what.** The service map builds itself from real traffic.
- **The blast radius of a failure**: which callers are affected when one dependency fails.

### Sampling

Recording every span of every request is expensive at scale. Two approaches:

- **Head sampling**: decide at the start of the request (keep 10%). Cheap and simple, but you'll throw away most errors, because you decided before you knew.
- **Tail sampling**: buffer the whole trace, then decide: keep all errors, all slow requests, and a small percentage of the rest. Much more useful, and it needs a collector tier that sees complete traces. I go into the mechanics in [OpenTelemetry from zero to production](/devlog/opentelemetry-from-zero-to-production).

### Exemplars connect metrics to traces

An **exemplar** is a trace ID attached to a metric sample. A latency histogram with exemplars shows dots on the graph; click the dot at the p99 spike and you're looking at a real slow request, not guessing which one to search for. It's the single most effective "metrics → traces" shortcut, and most modern stacks (Prometheus, Grafana, OpenTelemetry SDKs) support it.

## Kubernetes-specific signals you should have from day one

Applications aren't the only things that break. These are the cluster-level sources I install everywhere:

- **kube-state-metrics**: the desired vs actual state of every object. Deployments with unavailable replicas, pods stuck in Pending, containers restarting, and **why** they last terminated:

```promql
# Containers whose last termination was an OOM kill
kube_pod_container_status_last_terminated_reason{reason="OOMKilled"} == 1

# Deployments not at their desired replica count for 10 minutes
kube_deployment_status_replicas_available < kube_deployment_spec_replicas
```

- **Kubelet and cAdvisor metrics**: CPU, memory, network and filesystem per container. CPU throttling is the one people overlook:

```promql
# Share of CPU periods in which the container was throttled by its limit
sum by (namespace, pod, container) (rate(container_cpu_cfs_throttled_periods_total[5m]))
/
sum by (namespace, pod, container) (rate(container_cpu_cfs_periods_total[5m]))
```

  High throttling with low average CPU means the limit is too tight for bursts: latency suffers while dashboards show "only 30% CPU".

- **node-exporter**: disk, filesystem, memory pressure, network errors, conntrack table usage per node.
- **Kubernetes events**: scheduling failures, image pull errors, probe failures, evictions. The API server only keeps them for about an hour by default, so export them to your log backend, or you'll lose the most useful clue of the night.
- **Control plane and DNS**: API server request latency and error rates, etcd health on self-managed clusters, CoreDNS errors and latency. Half of "the network is slow" turns out to be DNS.
- **Network flows**: with Cilium, Hubble gives you per-flow visibility with policy verdicts. I covered it in [Cilium in practice](/devlog/cilium-in-practice).

## Alerts: page on symptoms, ticket on causes

Bad alerting is the fastest way to burn out an on-call rotation. My rules:

1. **Page only for user-facing symptoms**: error rate, latency, availability of a user journey, ideally as an SLO burn rate. If users aren't affected, it can wait until morning.
2. **Causes become tickets or dashboards**: disk at 80%, a pod restarting once, a certificate expiring in 14 days. Important, not urgent.
3. **Every page has a runbook link** and a clear first action.
4. **Use `for:` durations** so a single bad scrape doesn't wake anyone.
5. **Review alerts every week.** Any alert that fired and needed no action gets fixed or deleted.

```yaml
- alert: ApiHighErrorRatio
  expr: |
    sum(rate(http_server_requests_total{job="api", code=~"5.."}[5m]))
    /
    sum(rate(http_server_requests_total{job="api"}[5m])) > 0.02
  for: 10m
  labels:
    severity: page
    team: orders
  annotations:
    summary: "orders-api: more than 2% of requests failing for 10 minutes"
    dashboard: https://grafana.example.com/d/orders-api
    runbook_url: https://runbooks.example.com/orders-api/high-error-ratio
```

In Alertmanager, **group** related alerts (one notification per incident, not fifty), **route** by team label, and use **inhibition** so a cluster-wide outage doesn't also send every per-service alert. Better still, replace fixed thresholds like the 2% above with error-budget burn rates; that's a big topic, which I cover in [SRE without the buzzwords](/devlog/sre-slos-error-budgets-and-incidents).

## Dashboards: a hierarchy, not a wall

The worst dashboard has 60 panels and no story. I build three levels:

<!-- screenshot:grafana-namespace-pods -->

![Grafana dashboard with CPU and memory usage per pod in the shop namespace](./images/grafana-namespace-pods.png)

<p class="img-caption">kube-prometheus-stack's Compute Resources / Namespace (Pods) dashboard for my lab's shop namespace. The top row says No data because the demo pods set no requests or limits, which is a finding in itself.</p>

<!-- /screenshot:grafana-namespace-pods -->

1. **Service overview**: RED, SLO status and error budget, saturation, recent deploys as annotations. One per service, same layout everywhere, so anyone on call can read any service's dashboard.
2. **Dependency and drill-down**: per-route latency, database and cache calls, queue lag, downstream error rates.
3. **Platform**: nodes, cluster capacity, control plane, ingress or gateway, DNS.

Dashboards live in Git (provisioned JSON, Jsonnet or Terraform), reviewed like code. A dashboard someone tweaked by hand at 3 a.m. and nobody saved is how teams lose the one panel they needed.

## A real debugging walk-through

Here's how it fits together on a good day.

1. **The page**: the orders API is burning its error budget; latency SLO breached for a subset of requests.
2. **Service dashboard**: p99 latency is up only on `POST /orders`; error ratio up slightly; CPU normal; a deploy happened 40 minutes ago, but the spike started 10 minutes ago, so probably not the deploy.
3. **Exemplar**: click a dot at the top of the latency panel; open the trace.
4. **Trace**: 4.1 seconds total, 3.9 of them in one database span: `UPDATE inventory ...`.
5. **Logs for that `trace_id`**: a lock wait timeout warning from the database driver, with the inventory item ID.
6. **Database metrics**: lock waits climbing since a scheduled batch job started reindexing that table.
7. **Mitigation**: pause the batch job; latency recovers in a minute. **Follow-up**: move the job to an off-peak window and make it work in smaller batches.

No grepping, no guessing. Each step was one click from the previous one, because the signals shared identifiers: service name, route, trace ID, timestamps.

## Keeping the bill under control

Observability data grows faster than traffic. What actually moves the cost:

- **Metrics**: drop unused series, cap cardinality, use longer scrape intervals for slow-moving infrastructure metrics.
- **Logs**: the biggest bill in most setups. Fix chatty services, sample debug logs, shorten retention for low-value data.
- **Traces**: tail sampling. Keep errors and slow requests, sample the boring majority down to a few percent.
- **Make cost visible per team.** Volume per namespace on a dashboard changes behaviour faster than any policy.

## Where to start

If you're starting from almost nothing, in this order:

1. RED metrics for every service and kube-state-metrics for the cluster.
2. Structured JSON logs with a consistent schema, shipped centrally.
3. A service overview dashboard template, applied to every service.
4. Symptom-based alerts with runbooks; delete the noisy ones.
5. Tracing on the most important user journey, with trace IDs in logs.
6. SLOs and burn-rate alerting.
7. Exemplars, tail sampling, profiling.

## The short version

- Monitoring tells you something is wrong; observability lets you find out why without shipping new code.
- RED for services, USE for resources; histograms, not averages; keep labels bounded.
- Structured JSON logs with trace IDs; parse at the edge, index little, retain by value.
- Traces show where time goes; tail sampling keeps the interesting ones; exemplars link metrics to traces.
- Page on user-facing symptoms with runbooks, ticket on causes, review alerts weekly.
