---
title: 'OpenTelemetry from zero to production: SDKs, the Collector and Kubernetes'
description: 'What I wish I had known before rolling out OpenTelemetry: instrumentation, the Operator, agent and gateway Collectors, tail sampling, OTTL, semantic conventions and the mistakes that cost me a weekend.'
date: 2026-07-17
tags: ['OpenTelemetry', 'Observability', 'Kubernetes']
quiz:
  - q: "What is OpenTelemetry not?"
    options:
      - "A collector"
      - "A storage backend"
      - "A set of SDKs"
      - "A protocol"
    answer: 1
    why: "It produces and moves telemetry; you still need a backend."
  - q: "Which Collector processor should come first?"
    options:
      - "memory_limiter"
      - "k8sattributes"
      - "tail_sampling"
      - "batch"
    answer: 0
    why: "It refuses data before the Collector runs out of memory."
  - q: "Why does tail sampling need the loadbalancing exporter?"
    options:
      - "To compress"
      - "To retry"
      - "All spans of a trace must reach the same gateway replica"
      - "To encrypt"
    answer: 2
    why: "It routes by trace ID so each replica sees complete traces."
---

OpenTelemetry has quietly become the default way to produce telemetry. Most vendors accept it, most languages have a mature SDK, and the Collector has turned into the Swiss Army knife of observability pipelines. I've rolled it out on clusters where it replaced three different agents, and I went on to take the OpenTelemetry Certified Associate exam because I wanted to understand the parts I was using by trial and error.

This post is the guide I wish I'd had: what OpenTelemetry is (and isn't), how to instrument services, how to run the Collector on Kubernetes, and what breaks in production.

## What OpenTelemetry is, and what it isn't

OpenTelemetry (OTel) is a **vendor-neutral standard and toolkit for producing and moving telemetry**:

- **APIs and SDKs** for every major language, to create traces, metrics and logs from your code.
- **Zero-code instrumentation** (agents and auto-instrumentation) for common frameworks and libraries.
- **OTLP**, the OpenTelemetry Protocol, over gRPC (port 4317) or HTTP (port 4318).
- **Semantic conventions**: agreed names for attributes such as `http.request.method`, `service.name` or `k8s.pod.name`, so data from different services and languages lines up.
- **The Collector**: a standalone service that receives, processes and exports telemetry.

What it **isn't**: a backend. OpenTelemetry doesn't store or visualise anything. You still need Prometheus, Tempo, Jaeger, Loki, Elasticsearch, New Relic, Datadog or another backend. That's the point: you instrument once and can change backends without touching application code.

Traces, metrics and logs are mature across the main languages. **Profiles** are being added as a fourth signal; the specification declared them alpha in 2026, so treat profiling support as early.

## The architecture I use

<figure class="flow" data-reveal aria-label="Applications send OTLP to a Collector agent on each node, which enriches and forwards to a gateway Collector that samples and exports to backends">
<div class="flow-row">
<div class="flow-col">
<div class="flow-node">Services<small>SDK or auto-instrumentation</small></div>
<div class="flow-node is-dashed">Container logs<small>/var/log/pods</small></div>
</div>
<div class="flow-edge" aria-hidden="true"><i></i><em>OTLP</em></div>
<div class="flow-node is-accent">Agent Collector<small>DaemonSet · k8sattributes · batch</small></div>
<div class="flow-edge" aria-hidden="true"><i></i><em>OTLP</em></div>
<div class="flow-node is-accent">Gateway Collector<small>Deployment · tail sampling · redaction</small></div>
<div class="flow-edge" aria-hidden="true"><i></i><em>export</em></div>
<div class="flow-col">
<div class="flow-node">Metrics<small>Prometheus</small></div>
<div class="flow-node">Traces<small>Tempo · Jaeger</small></div>
<div class="flow-node">Logs<small>Loki · Elasticsearch</small></div>
</div>
</div>
<figcaption>Agents on every node do cheap local work. A gateway tier does the expensive, cluster-wide work and holds the backend credentials.</figcaption>
</figure>

- **Agent Collector (DaemonSet)**: one per node. Receives OTLP from pods on that node, tails container log files, scrapes kubelet stats, and adds Kubernetes metadata. Keeping this hop local means apps never block on a remote backend.
- **Gateway Collector (Deployment)**: a horizontally scaled tier. Tail sampling, redaction, routing to multiple backends, and the only place that holds backend credentials.

Small clusters can skip the gateway. I add it as soon as I want tail sampling, more than one backend, or credentials kept off the nodes.

## Instrumenting services

### Start with resource attributes

A **resource** describes what is producing telemetry. Get these right first, because every query you'll ever write filters on them:

```bash
OTEL_SERVICE_NAME=orders-api
OTEL_RESOURCE_ATTRIBUTES=service.version=2.14.1,deployment.environment.name=production
OTEL_EXPORTER_OTLP_ENDPOINT=http://$(NODE_IP):4318
OTEL_EXPORTER_OTLP_PROTOCOL=http/protobuf
OTEL_TRACES_SAMPLER=parentbased_traceidratio
OTEL_TRACES_SAMPLER_ARG=1.0
```

The most common mistake in every OpenTelemetry rollout: a missing `service.name`. Everything then shows up as `unknown_service:java` or similar, and nobody can find anything.

Sending to the node-local agent through the node IP (injected with the downward API, `status.hostIP`) avoids a cross-node hop. A Service with `internalTrafficPolicy: Local` does the same with a stable DNS name.

### Zero-code instrumentation

For Java, .NET, Python and Node.js, auto-instrumentation covers inbound HTTP and gRPC, outbound HTTP clients, database drivers, message clients and popular frameworks, without code changes. For Go, which can't be instrumented by injecting an agent, there's compile-time instrumentation and an eBPF-based approach.

On Kubernetes, the **OpenTelemetry Operator** injects it for you. Define an `Instrumentation` resource once per namespace:

```yaml
apiVersion: opentelemetry.io/v1alpha1
kind: Instrumentation
metadata:
  name: default
  namespace: shop
spec:
  exporter:
    endpoint: http://otel-agent.observability.svc:4318
  propagators: [tracecontext, baggage]
  sampler:
    type: parentbased_traceidratio
    argument: "1"
  resource:
    addK8sUIDAttributes: true
```

Then opt pods in with one annotation on the pod template:

```yaml
metadata:
  annotations:
    instrumentation.opentelemetry.io/inject-java: "true"   # or -dotnet, -python, -nodejs
```

The Operator's webhook adds an init container that copies the agent into the pod and sets the environment variables. Restart the Deployment and traces appear.

### Manual spans for what matters to the business

Auto-instrumentation shows HTTP calls and database queries. It doesn't know that "charge the card" is the step that matters. Add a few manual spans and attributes around business operations:

```python
from opentelemetry import trace

tracer = trace.get_tracer("orders.checkout")

def charge(order):
    with tracer.start_as_current_span("payment.charge") as span:
        span.set_attribute("payment.provider", order.provider)
        span.set_attribute("order.items", len(order.items))
        try:
            return provider.charge(order)
        except ProviderTimeout as e:
            span.record_exception(e)
            span.set_status(trace.Status(trace.StatusCode.ERROR, "provider timeout"))
            raise
```

Keep span attributes **useful and bounded**. An order ID is fine on a span (spans are individual events); it would be a disaster as a metric label.

### Context propagation across queues

HTTP and gRPC propagate trace context automatically. Message queues often don't. If a producer publishes to RabbitMQ or Kafka and the consumer starts a new trace, you lose the link between "request accepted" and "order processed".

The fix: inject the context into message headers on publish, extract it on consume. Many client libraries' instrumentations do this; check that they do, or do it yourself with the propagator API. (My [RabbitMQ notes](/devlog/rabbitmq-on-kubernetes) cover the broker side.)

## The Collector, properly

A Collector configuration is a set of components wired into **pipelines**:

- **Receivers** get data in: `otlp`, `prometheus`, `filelog`, `kubeletstats`, `k8s_cluster`, `hostmetrics`...
- **Processors** transform it: `memory_limiter`, `batch`, `k8sattributes`, `resourcedetection`, `filter`, `transform`, `tail_sampling`...
- **Exporters** send it out: `otlp`, `otlphttp`, `prometheusremotewrite`, `loadbalancing`, vendor exporters...
- **Connectors** join pipelines: `spanmetrics` turns traces into RED metrics; `routing` sends data to different pipelines by attribute.
- **Extensions** add capabilities: `health_check`, `pprof`, `file_storage` for persistent queues, authenticators.

### The agent (DaemonSet)

```yaml
receivers:
  otlp:
    protocols:
      grpc:
        endpoint: "${env:MY_POD_IP}:4317"
      http:
        endpoint: "${env:MY_POD_IP}:4318"
  filelog:
    include: [/var/log/pods/*/*/*.log]
    exclude: [/var/log/pods/observability_otel-*/*/*.log]   # don't ingest our own logs
    include_file_path: true
    operators:
      - type: container          # parses the runtime's log format and pod metadata from the path
  kubeletstats:
    auth_type: serviceAccount
    endpoint: "https://${env:K8S_NODE_NAME}:10250"
    collection_interval: 30s

processors:
  memory_limiter:
    check_interval: 1s
    limit_percentage: 80
    spike_limit_percentage: 20
  k8sattributes:
    extract:
      metadata: [k8s.namespace.name, k8s.pod.name, k8s.deployment.name, k8s.node.name, k8s.container.name]
      labels:
        - tag_name: app.team
          key: team
          from: pod
    pod_association:
      - sources:
          - from: resource_attribute
            name: k8s.pod.ip
      - sources:
          - from: connection
  resourcedetection:
    detectors: [env, system]
  batch:
    send_batch_size: 8192
    timeout: 5s

exporters:
  otlp/gateway:
    endpoint: otel-gateway.observability.svc:4317
    tls:   # use mTLS between agent and gateway in production
      insecure: true
    sending_queue:
      enabled: true
      queue_size: 5000
    retry_on_failure:
      enabled: true

service:
  pipelines:
    traces:
      receivers: [otlp]
      processors: [memory_limiter, k8sattributes, resourcedetection, batch]
      exporters: [otlp/gateway]
    metrics:
      receivers: [otlp, kubeletstats]
      processors: [memory_limiter, k8sattributes, resourcedetection, batch]
      exporters: [otlp/gateway]
    logs:
      receivers: [otlp, filelog]
      processors: [memory_limiter, k8sattributes, resourcedetection, batch]
      exporters: [otlp/gateway]
```

Things in there that matter:

- **`${env:MY_POD_IP}` as the bind address.** Since Collector v0.104, receivers bind to `localhost` by default, a security hardening change. In a container that means nothing outside the pod can reach it. Bind explicitly to the pod IP (from the downward API) or `0.0.0.0`.
- **`memory_limiter` first.** It makes the Collector refuse data (and makes clients retry) before it runs out of memory. Without it, a traffic spike gets the Collector OOM-killed and you lose everything buffered.
- **`batch` last** before the exporter, for efficient sends.
- **`k8sattributes`** adds namespace, pod, deployment and labels to every signal by matching the sender's IP. It needs RBAC to `get`, `list` and `watch` pods, namespaces and ReplicaSets. Without the metadata, your telemetry says "something somewhere".
- **Sending queues and retries** smooth over gateway restarts. For data you can't afford to lose, back the queue with the `file_storage` extension so it survives a Collector restart.

### The gateway (Deployment)

```yaml
processors:
  memory_limiter:
    check_interval: 1s
    limit_percentage: 80
    spike_limit_percentage: 20

  filter/noise:
    error_mode: ignore
    traces:
      span:
        - 'attributes["url.path"] == "/healthz"'
        - 'attributes["url.path"] == "/ready"'

  transform/redact:
    error_mode: ignore
    trace_statements:
      - context: span
        statements:
          - delete_key(attributes, "http.request.header.authorization")
          - replace_pattern(attributes["url.query"], "token=[^&]+", "token=REDACTED")
    log_statements:
      - context: log
        statements:
          - replace_pattern(body, "\\b\\d{13,16}\\b", "[REDACTED-NUMBER]")

  tail_sampling:
    decision_wait: 10s
    num_traces: 200000
    policies:
      - name: keep-errors
        type: status_code
        status_code:
          status_codes: [ERROR]
      - name: keep-slow
        type: latency
        latency:
          threshold_ms: 1000
      - name: baseline
        type: probabilistic
        probabilistic:
          sampling_percentage: 10

  batch: {}

connectors:
  spanmetrics:
    dimensions:
      - name: http.request.method
      - name: http.response.status_code
      - name: http.route

exporters:
  otlphttp/prometheus:
    endpoint: http://prometheus.monitoring.svc:9090/api/v1/otlp
  otlp/tempo:
    endpoint: tempo.monitoring.svc:4317
    tls:
      insecure: true
  otlphttp/loki:
    endpoint: http://loki.monitoring.svc:3100/otlp

service:
  pipelines:
    traces:
      receivers: [otlp]
      processors: [memory_limiter, filter/noise, transform/redact, tail_sampling, batch]
      exporters: [otlp/tempo, spanmetrics]
    metrics:
      receivers: [otlp, spanmetrics]
      processors: [memory_limiter, batch]
      exporters: [otlphttp/prometheus]
    logs:
      receivers: [otlp]
      processors: [memory_limiter, transform/redact, batch]
      exporters: [otlphttp/loki]
```

- **OTTL** (OpenTelemetry Transformation Language), used by `transform` and `filter`, is how you edit telemetry in flight: delete attributes, rewrite values, redact patterns, drop noise. I use it as a safety net for secrets that slip into attributes or log bodies.
- **The `spanmetrics` connector** builds request rate, error and duration metrics from traces. Note its position in the traces pipeline: it sees spans **after** tail sampling here, so its counts would be skewed. In real setups I put spanmetrics in a separate traces pipeline **before** sampling, so metrics count 100% of requests while only sampled traces are stored.
- **Prometheus accepts OTLP natively** since Prometheus 3 (with the OTLP receiver enabled via `--web.enable-otlp-receiver`), and Loki has a native OTLP endpoint. Fewer translation layers, fewer surprises.

### Tail sampling needs whole traces

Tail sampling decides per trace, so **all spans of a trace must reach the same gateway replica**. With several replicas behind a normal Service, spans are spread randomly and every replica sees fragments.

The fix is a two-layer gateway, or the agents themselves, using the `loadbalancing` exporter, which hashes by trace ID:

```yaml
exporters:
  loadbalancing:
    routing_key: traceID
    protocol:
      otlp:
        tls:
          insecure: true
    resolver:
      k8s:
        service: otel-gateway-headless.observability
```

It resolves the gateway pods through a headless Service and sends each trace to a consistent pod. When gateway pods scale, a small fraction of in-flight traces get split; that's an acceptable trade-off.

## Running Collectors with the Operator

The same Operator that injects instrumentation also manages Collectors:

```yaml
apiVersion: opentelemetry.io/v1beta1
kind: OpenTelemetryCollector
metadata:
  name: agent
  namespace: observability
spec:
  mode: daemonset          # or deployment, statefulset, sidecar
  image: otel/opentelemetry-collector-contrib:<pinned-version>
  env:
    - name: MY_POD_IP
      valueFrom:
        fieldRef:
          fieldPath: status.podIP
    - name: K8S_NODE_NAME
      valueFrom:
        fieldRef:
          fieldPath: spec.nodeName
  volumeMounts:
    - name: varlogpods
      mountPath: /var/log/pods
      readOnly: true
  volumes:
    - name: varlogpods
      hostPath:
        path: /var/log/pods
  config:
    # the agent config from above
```

The Helm chart works just as well. What matters: **pin the image version**, and keep the config in Git like everything else.

## Semantic conventions: the boring part that makes it work

Telemetry is only queryable across services if everyone uses the same names. The HTTP conventions are stable now, and they renamed things you might know from older instrumentation:

| Older name | Current stable name |
| --- | --- |
| `http.method` | `http.request.method` |
| `http.status_code` | `http.response.status_code` |
| `http.url` | `url.full` |
| `http.target` | `url.path` and `url.query` |
| `net.peer.name` | `server.address` |

Mixed fleets will emit both for a while. Dashboards that filter on `http.status_code` silently show nothing for services already on the new conventions. When upgrading instrumentation, check your dashboards and alerts, or normalise names in the Collector with OTTL until everything has moved.

## Operating the Collector

The Collector is now part of your critical path for debugging. Treat it like production software:

- **Monitor the Collector itself.** It exposes its own metrics. The ones I alert on:
  - `otelcol_receiver_refused_*`: data refused, usually by `memory_limiter`. You're under-provisioned.
  - `otelcol_exporter_send_failed_*`: backend unreachable or rejecting.
  - `otelcol_exporter_queue_size` vs `otelcol_exporter_queue_capacity`: queue filling up; data loss is coming.
- **Health checks**: the `health_check` extension for liveness and readiness probes.
- **Resource requests and an HPA** for the gateway. Tail sampling holds traces in memory for `decision_wait`, so memory scales with traffic × wait time.
- **A [PodDisruptionBudget](/devlog/poddisruptionbudget)** for the gateway, and a rolling update strategy for the DaemonSet.
- **Build your own distribution.** The contrib image ships hundreds of components. The OpenTelemetry Collector Builder (`ocb`) creates a binary with only the components you use: smaller image, smaller attack surface, fewer CVEs to patch.
- **Network exposure**: receivers bound to the pod IP, NetworkPolicies so only pods in the cluster can send, mTLS between agents and gateway. If you collect browser telemetry, use a separate, authenticated ingress with CORS and rate limits, never the internal Collector.

## A rollout plan that works

What I'd do again, in this order:

1. **Deploy the agent Collector** with `k8sattributes`, exporting to your current backend. Nothing changes for apps yet.
2. **Instrument one important service** with auto-instrumentation. Fix `service.name`, check that traces show up with Kubernetes metadata.
3. **Make sure the edge propagates context.** Your ingress or Gateway should start or continue traces (Envoy-based gateways and most ingress controllers support it), so traces begin where the user's request enters.
4. **Follow one user journey end to end**, service by service, including queues.
5. **Add trace IDs to logs**, so logs and traces link both ways.
6. **Move metrics and logs** to the Collector one signal at a time, replacing older agents.
7. **Add the gateway**: redaction, tail sampling, spanmetrics.
8. **Tune**: drop noise, cap cardinality, set retention.

## Mistakes I made so you don't have to

- **No `memory_limiter`.** A load test OOM-killed the gateway repeatedly; every restart lost the in-memory batch. Five lines of config fixed it.
- **Default bind address after an upgrade.** After the move to `localhost` as the default, a Collector upgrade made every receiver unreachable from other pods. Everything looked healthy; nothing arrived.
- **High-cardinality spanmetrics dimensions.** Adding `url.path` (with IDs inside) as a dimension created a series per order. Use `http.route`, the template.
- **Tail sampling behind a plain Service.** Sampled traces were missing spans, which looked like broken instrumentation for days.
- **Forgetting the queue.** Context wasn't propagated through the message broker, so every consumer started a new trace and the most interesting part of each request was disconnected.

## The short version

- OpenTelemetry standardises instrumentation, protocol and naming; it isn't a backend.
- Set `service.name` and resource attributes first; use the Operator for zero-code instrumentation; add manual spans for business steps.
- Agent DaemonSet for local collection and Kubernetes metadata; gateway Deployment for sampling, redaction and credentials.
- `memory_limiter` first, `batch` last, bind receivers to the pod IP, queues with retries.
- Tail sampling needs the `loadbalancing` exporter keyed by trace ID; spanmetrics belongs before sampling.
- Monitor the Collector itself, build a minimal distribution, and keep semantic conventions consistent.
