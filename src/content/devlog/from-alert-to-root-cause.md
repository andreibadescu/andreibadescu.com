---
title: 'From alert to root cause: walking one failed request through the mesh'
description: 'What to do with metrics, traces and logs when something breaks: one failing request on a payments API, from a burn-rate alert to Envoy response flags, Hubble drops and a revert.'
date: 2026-12-08
tags: ['Observability', 'Debugging', 'SRE', 'Kubernetes', 'Cilium']
quiz:
  - q: "The caller's sidecar logs a 503 with the UF flag, and Hubble shows 'Policy denied' DROPPED SYNs from the caller to the destination pod. Where is the fix?"
    options:
      - "An Istio AuthorizationPolicy"
      - "The destination's readiness probe"
      - "A Kubernetes or Cilium network policy"
      - "The VirtualService timeout"
    answer: 2
    why: "UF means the TCP connection never came up, and a policy-denied drop at L3/L4 is the network policy layer, below the mesh."
  - q: "A request gets a 403 with the body 'RBAC: access denied'. What produced it?"
    options:
      - "An Istio AuthorizationPolicy, enforced by the destination's Envoy RBAC filter"
      - "The application's own auth middleware"
      - "A Cilium network policy dropping packets"
      - "The Kubernetes API server's RBAC"
    answer: 0
    why: "That body comes from Envoy's RBAC filter, which is how Istio enforces AuthorizationPolicy. Network policies drop packets; they don't answer with a 403."
  - q: "You've reverted the change. How do you know the incident is over?"
    options:
      - "The pods are Running and Ready"
      - "The Argo CD app is Synced"
      - "Nobody has complained for ten minutes"
      - "The success ratio and burn rate for the affected endpoint are back within the SLO"
    answer: 3
    why: "Recovery is a user-facing fact. Confirm it on the same signal that paged you."
---

"Metrics, logs, traces, dashboards and alerts" is the manual answer to how you make sure you can troubleshoot a broken system. It's true and it's not enough. What matters is what you do with those signals at the moment something fails: an alert that describes what users feel, two minutes of scoping, one failing request followed hop by hop until the hop that broke, a proxy log that tells you which layer said no, and a fix that goes back through Git. This post walks through exactly that, on one hypothetical request.

I've written separately about [what each signal is for](/devlog/observability-in-practice), [SLOs and burn-rate alerts](/devlog/sre-slos-error-budgets-and-incidents) and [setting up OpenTelemetry](/devlog/opentelemetry-from-zero-to-production). This one assumes all of that exists and asks the harder question: now what?

<figure class="flow" data-reveal aria-label="The path from an alert to a fix: the alert fires, you scope it, follow one request, read the proxy's verdict, fix it through Git and confirm on the SLO, then turn what you learned into an alert or runbook">
<div class="flow-row"><div class="flow-node is-accent">Alert<small>burn rate, per endpoint</small></div><div class="flow-edge" aria-hidden="true"><i></i></div><div class="flow-node">Scope<small>route · caller · zone · change</small></div><div class="flow-edge" aria-hidden="true"><i></i></div><div class="flow-node">One request<small>trace ID → logs</small></div><div class="flow-edge" aria-hidden="true"><i></i></div><div class="flow-node">Proxy verdict<small>code · flags · details</small></div><div class="flow-edge" aria-hidden="true"><i></i></div><div class="flow-node">Fix in Git<small>confirm on the SLO</small></div><div class="flow-edge" aria-hidden="true"><i></i></div><div class="flow-node is-dashed">Next time<small>alert · owner · runbook</small></div></div>
<figcaption>Each step narrows the search using an identifier the previous step handed you.</figcaption>
</figure>

## The example: a payments API

Imagine a payments API on Kubernetes. Requests enter through an Istio ingress gateway, reach `payments-api`, which calls `fraud-check` and then `ledger`. Every pod has an Istio sidecar. Cilium is the CNI and enforces network policies, default-deny per namespace. Istio AuthorizationPolicies decide which workload identities may call which service. (How those two layers split the work is a post of its own: [network policy vs Istio](/devlog/network-policy-vs-istio).)

Someone merged a policy change. Something stopped working. Here's how I'd get from the page to the cause.

## 1. The alert: a symptom, per endpoint, against an SLO

The page shouldn't say "ledger pod CPU high" or "NetworkPolicy changed". It should say what users feel: **`POST /v1/payments` is failing fast enough to burn through the month's error budget in about two days.**

That means success rate and latency, per endpoint, measured against an SLO, alerted as a burn rate. The theory and the full set of windows are in the [SLO post](/devlog/sre-slos-error-budgets-and-incidents); this is the fast-burn condition for a 99.9% availability SLO, grouped by route so the alert names the endpoint:

```promql
(
  sum by (route) (rate(http_server_requests_total{job="payments-api", code=~"5.."}[1h]))
  /
  sum by (route) (rate(http_server_requests_total{job="payments-api"}[1h]))
) > (14.4 * 0.001)
and
(
  sum by (route) (rate(http_server_requests_total{job="payments-api", code=~"5.."}[5m]))
  /
  sum by (route) (rate(http_server_requests_total{job="payments-api"}[5m]))
) > (14.4 * 0.001)
```

The `and` keeps only routes that match on both sides, so the alert fires per route when the hour proves it's significant and the last five minutes prove it's still happening. Latency gets the same treatment as a threshold SLI ("99% of payment requests complete in under 500 ms", from histogram buckets), not an average.

Two details that make this alert honest for payments:

- **A declined card is not an error.** The issuer said no, the API reported it correctly: that's a business outcome, whether your API returns it as a 402 or a 200 with a decline status. Count what the platform got wrong: 5xx, timeouts, and requests that never got an answer. The opposite trap is worse: if a timeout talking to the card processor gets mapped to "declined", the platform is failing and the SLI calls it success. Make sure provider errors stay errors.
- **Measure where the user is.** If `payments-api` never received a request because the gateway timed out or the connection failed, the app's own counter never saw it. The gateway's metrics (Istio's `istio_requests_total` with `reporter="source"` on the gateway) catch those.

## 2. Scope it in two minutes

Before opening a single trace, I answer four questions from metrics I already have. Each one halves the search space.

1. **One endpoint or all?** If only `POST /v1/payments` is burning and `GET /v1/payments/{id}` is fine, it's something on the write path, not the gateway, DNS or the whole cluster.
2. **One caller or all?** Istio's standard metrics carry `source_workload`, `destination_workload`, `response_code` and `response_flags`, so one query splits failures by who called whom and how it failed:

   ```promql
   sum by (source_workload, destination_workload, response_code, response_flags) (
     rate(istio_requests_total{reporter="source", destination_workload_namespace="payments", response_code=~"5.."}[5m])
   )
   ```

   If every failure is `payments-api → ledger` with the same flag, you already know the hop.
3. **One zone or node, or all?** Failures pinned to one zone point at infrastructure; failures everywhere point at configuration or code.
4. **Did it start with a change?** Deploys, policy merges, mesh upgrades and config changes should be annotations on the dashboard. If the error line starts climbing a minute after a policy PR was synced, that's your first suspect.

The fourth question is the one teams skip, because changes aren't recorded where the graphs are. With GitOps, the record is the repository:

```console
$ git log --since="2 hours ago" --oneline -- policies/ mesh/ apps/payments/
```

## 3. Follow one failing request

Metrics told us where. A trace tells us what happened to one specific request.

The gateway starts a trace (or continues one from the client) and passes the context on in the W3C `traceparent` header. Its format is `version-traceid-parentid-traceflags`, and the spec's example is `00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01`: a 16-byte trace ID, the 8-byte ID of the calling span, and flags where `01` means sampled. Sidecars emit spans on their own, but they can't join an inbound request to the outbound calls it causes; each application has to forward `traceparent` and `tracestate` (OpenTelemetry instrumentation does it for you). If it doesn't, the trace breaks into pieces exactly where you need it whole.

Pick one failed `POST /v1/payments` from an exemplar or the trace search, and read it top to bottom:

- The gateway span: 503.
- The `payments-api` span: the `fraud-check` call succeeded; the client span for `ledger` failed after a long wait.
- **There is no server span for `ledger` at all.**

That last point matters. A missing server span means the request never reached the `ledger` sidecar. Whatever failed, failed before the destination's proxy saw an HTTP request.

Then take the trace ID into the logs. Applications using OpenTelemetry log correlation write `trace_id` and `span_id` on every log line, so one search returns the `payments-api` log lines for this exact request. For the proxies, add Envoy's `%TRACE_ID%` command operator to the mesh access log format; Istio's default format includes `x-request-id` but not the trace ID. Now the app logs, the proxy logs and the trace all share one key.

## 4. Read what the proxy tells you

Envoy already knows which layer refused the request. With Istio, access logs are switched on with the Telemetry API or `meshConfig.accessLogFile`, and the default format includes the three fields that matter here: `%RESPONSE_CODE%`, `%RESPONSE_FLAGS%` and `%RESPONSE_CODE_DETAILS%`, plus `%UPSTREAM_TRANSPORT_FAILURE_REASON%` for TLS problems. Here are the main patterns and where each one sends you.

### 403 with "RBAC: access denied": an AuthorizationPolicy

This 403 is a real HTTP response from the destination's sidecar. Istio enforces AuthorizationPolicy with Envoy's RBAC filter, and its denial body is `RBAC: access denied`. In the destination's access log, `%RESPONSE_CODE_DETAILS%` reads `rbac_access_denied_matched_policy[...]` with the name of the policy that denied it, or `[none]` when no ALLOW policy matched. That distinction alone tells you whether someone added a DENY or an ALLOW stopped matching (a renamed service account is a classic).

```console
$ istioctl x authz check deployment/ledger -n payments
```

That lists the authorization policies the `ledger` proxy actually has, merged from mesh, namespace and workload level. Don't confuse this with Cilium's own L7 policies, which answer with `Access denied` from Cilium's proxy ([Cilium in practice](/devlog/cilium-in-practice)).

### 503 with UF: the connection never made it

Our trace said the request never reached `ledger`'s proxy. The caller's sidecar log agrees: 503, flag **UF**, *upstream connection failure*. `%RESPONSE_CODE_DETAILS%` starts with `upstream_reset_before_response_started`, with the reason in braces. If the mesh retried and ran out of attempts, **URX** (retry limit exceeded) appears next to it.

UF is a TCP problem, not an HTTP one, so stop looking at mesh policy and look at the packets. If Cilium dropped them, Hubble saw it:

```console
$ hubble observe --from-pod payments/payments-api --to-pod payments/ledger --verdict DROPPED --since 15m
$ hubble observe --namespace payments --drop-reason-desc POLICY_DENIED --since 15m
$ hubble observe --namespace payments --type policy-verdict --since 15m
```

A dropped flow shows source and destination, the port, the drop reason and the TCP flags. `Policy denied` on SYNs from `payments-api` to `ledger` on the app port is the whole story: a network policy (Kubernetes or Cilium) no longer allows that path, so the SYN is dropped and the caller's proxy gives up on connecting. On Hubble CLI 1.18 and later, `--print-policy-names` adds the names of the policies involved. Hubble keeps recent flows in a fixed-size buffer on each node, so look early, or export flows if you need history.

If Hubble shows the flows as forwarded, it isn't policy. Look at the next suspects: nothing listening on the port (the pod answers with a reset and the connection is refused), or a TLS failure, which `%UPSTREAM_TRANSPORT_FAILURE_REASON%` spells out.

### The other flags worth knowing

- **UH**, *no healthy upstream*, 503: there was nothing to connect to. Check the EndpointSlices; are the pods Ready, or has outlier detection ejected them all?
- **NR**, *no route found*, 404: the proxy had no route for that host or path. A typo in a VirtualService or HTTPRoute host, or a route that hasn't propagated.
- **UO**, *upstream overflow*, 503: circuit breaking. A connection-pool limit in a DestinationRule was reached; that's capacity, not connectivity.
- **UT**, *upstream request timeout*, 504: the connection worked and the upstream was too slow for the route timeout. This sends you back to the trace, to find where the time went.
- **UC**, *upstream connection termination*, 503: the upstream closed the connection. A common cause is an idle keep-alive connection closed by the app just as the proxy reuses it; timeouts have to line up ([TCP hangs, keepalives and timeouts](/devlog/tcp-hanging-keepalive-timeouts)).
- **DC**, *downstream connection termination*: the caller hung up first, usually because its timeout is shorter than yours.

Flags can be combined, comma-separated, and the full list is in Envoy's substitution formatter docs. If the proxies don't give a clear answer, [Wireshark for Kubernetes](/devlog/wireshark-for-kubernetes) is the next level down.

## 5. Fix it through the same path it broke

The policy change came through Git, so the fix goes through Git too. Find the commit from step 2, read the diff, and either revert it or fix it forward with a reviewed PR. In this example, maybe a label selector stopped matching `payments-api`, or the allowed port no longer matched the app port. A hand edit in the cluster is faster for about a minute; then the GitOps controller reverts your fix, or it survives and the repository no longer describes production.

Mitigation still comes first. If reverting is the fastest way to stop the burn, revert now and understand later.

Then confirm recovery on the signal that paged you, not on "the pod is running". The pods were running the whole time. Done means:

- the per-route error ratio for `POST /v1/payments` is back to normal and the burn-rate alert resolves (the short window makes that quick),
- the `payments-api → ledger` series in `istio_requests_total` shows no more UF,
- Hubble shows no new policy drops on that path,
- and a fresh trace has a `ledger` server span again.

## 6. Make the next one faster

The walk-through only works if the signals were there before the incident. After each one, I ask what would have made it shorter.

- **Anything diagnosed twice becomes an alert with an owner and a runbook.** If "UF to ledger, Hubble says policy denied" happens again, there should be an alert on policy drops for the namespace, routed to the team that owns those policies, linking a runbook with the exact Hubble commands above. Hubble can export drop metrics to Prometheus for exactly this.
- **Catch policy breakage before merge.** Policy changes deserve the same review and staging as code. Cilium's policy audit mode reports what would have been dropped without dropping it ([default-deny network policies at scale](/devlog/default-deny-network-policies-at-scale)); Istio AuthorizationPolicy has a dry-run annotation that does the same.
- **Dashboards start from the user-facing SLO and drill down**: SLO and burn rate per endpoint, then per caller and destination with response flags, then per pod and node, with change annotations on every panel. The hierarchy is in [Observability in practice](/devlog/observability-in-practice).
- **Correlate by IDs, not by content.** Trace ID, request ID, payment ID and workload names are what tie the signals together. Request and response payloads stay out of logs, and card data never goes near them: a card number in a log line drags your entire log pipeline into PCI DSS scope. Envoy's access logs don't include bodies by default; keep it that way, and don't log `Authorization` headers either.
- **Write down the decision tree** for your stack: 403 with RBAC details → AuthorizationPolicy; 503 UF with policy drops → network policy; UH → endpoints; UT → the trace. It's a page of text that saves the next person most of the first hour.

## The short version

- Page on symptoms: per-endpoint success and latency against an SLO, as a burn rate. Count what the platform got wrong, not declined cards.
- Scope first: which endpoint, which caller, which zone, which change.
- Follow one failing request by trace ID; a missing server span means the request never arrived.
- Read the proxy: 403 `RBAC: access denied` is Istio authorization; 503 UF is a connection that never formed, so check Hubble for policy drops; UT, UC and UH each point somewhere else.
- Fix through Git, confirm on the SLO, and turn every repeated diagnosis into an alert with an owner and a runbook.

## Further reading

- [Envoy: access logging](https://www.envoyproxy.io/docs/envoy/latest/configuration/observability/access_log/usage) and [command operators, including response flags](https://www.envoyproxy.io/docs/envoy/latest/configuration/advanced/substitution_formatter)
- [Envoy: response code details](https://www.envoyproxy.io/docs/envoy/latest/configuration/http/http_conn_man/response_code_details) and [the RBAC filter](https://www.envoyproxy.io/docs/envoy/latest/configuration/http/http_filters/rbac_filter)
- [Istio: Envoy access logs](https://istio.io/latest/docs/tasks/observability/logs/access-log/)
- [Istio: authorization for HTTP traffic](https://istio.io/latest/docs/tasks/security/authorization/authz-http/) and [security problems](https://istio.io/latest/docs/ops/common-problems/security-issues/)
- [Istio: standard metrics](https://istio.io/latest/docs/reference/config/metrics/)
- [Istio: distributed tracing overview](https://istio.io/latest/docs/tasks/observability/distributed-tracing/overview/)
- [istioctl reference: `x authz check`](https://istio.io/latest/docs/reference/commands/istioctl/)
- [Cilium: inspecting network flows with the Hubble CLI](https://docs.cilium.io/en/stable/observability/hubble/hubble-cli/)
- [W3C Trace Context](https://www.w3.org/TR/trace-context/)
- [Prometheus: logical operators](https://prometheus.io/docs/prometheus/latest/querying/operators/)
- [Google SRE Workbook: alerting on SLOs](https://sre.google/workbook/alerting-on-slos/)
