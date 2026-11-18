---
title: 'RabbitMQ: the mental model I wish I had on day one'
description: 'Exchanges, queues, bindings, acks and prefetch, then what changes when RabbitMQ runs on Kubernetes. Everything I check first when a queue starts growing.'
date: 2026-06-15
tags: ['Messaging', 'Kubernetes', 'Reliability']
---

The first time I was paged for RabbitMQ, the queue was at a few hundred thousand messages and climbing. I opened the management UI, saw a wall of numbers, and realised I didn't actually understand how a message got from a producer to a consumer. I could restart pods. I couldn't explain the system.

This is the model I built afterwards. It's the one I now explain to every new person on the team.

## Producers never write to queues

The most common misunderstanding: a producer does **not** publish to a queue. It publishes to an **exchange**, with a **routing key**. The exchange looks at its **bindings** and decides which queues get a copy.

<figure class="flow" data-reveal aria-label="A producer publishes to a topic exchange; bindings route copies to two queues, each read by its own consumers">
<div class="flow-row"><div class="flow-node">Producer<small>routing key orders.created</small></div><div class="flow-edge" aria-hidden="true"><i></i><em>publish</em></div><div class="flow-node is-accent">Exchange<small>topic: orders</small></div><div class="flow-edge" aria-hidden="true"><i></i><em>bindings</em></div><div class="flow-col"><div class="flow-node">Queue<small>orders.created</small></div><div class="flow-node">Queue<small>orders.# (audit)</small></div></div><div class="flow-edge" aria-hidden="true"><i></i><em>deliver</em></div><div class="flow-col"><div class="flow-node">Consumers<small>order service</small></div><div class="flow-node">Consumers<small>audit service</small></div></div></div>
<figcaption>The exchange decides where messages go; a message that matches no binding is dropped.</figcaption>
</figure>

```text
producer --(routing key)--> exchange --(bindings)--> queue(s) --> consumer(s)
```

There are four exchange types, and in practice you'll use three:

- **direct**: the routing key must match the binding key exactly. `orders.created` goes to queues bound with `orders.created`.
- **topic**: binding keys can use wildcards. `*` matches one word, `#` matches zero or more. A queue bound to `orders.#` gets `orders.created` and `orders.eu.cancelled`.
- **fanout**: ignores the routing key and copies the message to every bound queue. Good for "everyone needs to know".
- **headers**: routes on message headers instead of the key. I've seen it in the wild once.

If a message matches no binding, it's dropped silently unless the producer set the `mandatory` flag or the exchange has an alternate exchange. "We published it, it's gone" is very often a binding problem, not a broker problem.

## Acks are where reliability actually lives

A consumer gets a message and, at some point, **acknowledges** it. Only then does the broker delete it. If the consumer's connection dies before the ack, the message goes back to the queue and someone else gets it.

That gives you **at-least-once** delivery, which means duplicates are normal. Every consumer I write is idempotent: processing the same message twice must be harmless. Use a message ID and a "seen" table, or make the operation naturally idempotent (an upsert instead of an insert).

Two settings decide most of the behaviour:

- **Manual vs automatic ack.** With auto-ack, the broker considers the message delivered the moment it hits the socket. If your process crashes mid-work, the message is lost. Use manual acks for anything that matters.
- **Prefetch** (`basic.qos`). This is how many unacknowledged messages the broker will push to one consumer. With no limit, a single consumer can pull tens of thousands of messages into memory while its colleagues sit idle, and a restart dumps them all back on the queue at once.

```python
channel.basic_qos(prefetch_count=20)
channel.basic_consume(queue="orders", on_message_callback=handle, auto_ack=False)
```

My starting point is a prefetch of 10 to 50, then measure. Low prefetch spreads work evenly; high prefetch helps throughput when each message is cheap.

## Failed messages need somewhere to go

A message that always throws will be redelivered forever, burning CPU and blocking the queue. Give it an exit:

- A **dead letter exchange** (DLX): when a message is rejected without requeue, expires, or exceeds the queue length, it's republished to the DLX and lands in a dead letter queue you can inspect.
- On **quorum queues**, a **delivery limit**: after N redeliveries the message is dead-lettered instead of retried again.

The dead letter queue needs an alert. A DLQ nobody looks at is just a slower way of losing data.

## Classic vs quorum queues

If you're starting today, use **quorum queues** for anything you care about. They replicate with Raft across an odd number of nodes, survive a node loss without drama, and support delivery limits. Classic mirrored queues are gone in RabbitMQ 4, so there's no reason to design around them.

Classic queues are still fine for transient, high-churn, can-lose-it data. And if you need replay or very large fan-out, look at **streams**, which behave more like a log than a queue.

## What changes on Kubernetes

I run RabbitMQ with the **RabbitMQ Cluster Kubernetes Operator**. You describe a `RabbitmqCluster` and it manages the StatefulSet, the Services, the Erlang cookie and the config.

```yaml
apiVersion: rabbitmq.com/v1beta1
kind: RabbitmqCluster
metadata:
  name: broker
spec:
  replicas: 3
  persistence:
    storageClassName: managed-premium
    storage: 50Gi
  resources:
    requests: { cpu: "1", memory: 4Gi }
    limits: { memory: 4Gi }
```

Things I check on every cluster:

- **Three replicas, spread across zones.** Quorum queues need a majority, so three nodes in one zone is one zone outage away from read-only. Use [topology spread constraints](/devlog/pod-anti-affinity-vs-topology-spread-constraints) on the zone key.
- **A PodDisruptionBudget** with `maxUnavailable: 1`, so a node drain can't take two brokers at once. The operator can create one; [here's why it matters](/devlog/poddisruptionbudget).
- **Memory limit equals request.** RabbitMQ sizes its memory watermark from what it sees. If the limit is higher than what the node can give, the OOM killer decides when the broker dies, not RabbitMQ.
- **Persistent volumes on decent disks.** Quorum queues write a lot. Slow disks show up as publisher latency.
- **Heartbeats vs load balancer idle timeouts.** If clients connect through a cloud load balancer with a 4-minute idle timeout and heartbeats are off, idle connections die silently. I wrote about this in [TCP hanging and why keepalive exists](/devlog/tcp-hanging-keepalive-timeouts).

## When the queue is growing

My checklist, in order:

<figure class="term" data-reveal aria-label="Terminal: rabbitmqctl list_queues">
<div class="term-bar" aria-hidden="true"><span></span><span></span><span></span><b>rabbitmqctl list_queues</b></div>
<pre><code><span class="tl c"><i>$</i> rabbitmqctl list_queues name messages_ready messages_unacknowledged consumers</span>
<span class="tl o">Listing queues for vhost / ...</span>
<span class="tl o">name            messages_ready  messages_unacknowledged  consumers</span>
<span class="tl o">orders          <span class="warn">184213</span>          <span class="warn">20</span>                       1</span>
<span class="tl o">orders.dlq      <span class="err">37</span>              0                        0</span>
<span class="tl o">notifications   0               3                        4</span><span class="term-cursor" aria-hidden="true"></span></code></pre>
<figcaption>One consumer, prefetch full, and a dead letter queue nobody is watching.</figcaption>
</figure>

1. **Are consumers connected?** Management UI or `rabbitmqctl list_consumers`. Zero consumers means the problem is the app, not the broker.
2. **Unacked count.** If messages are delivered but not acked, consumers are stuck or slow. Look at their logs and their downstream dependencies.
3. **Publish rate vs deliver rate.** If publishers suddenly doubled, you need more consumers, not a bigger broker.
4. **Redelivery rate.** A high redeliver rate means a poison message loop. Check the DLQ and the delivery limit.
5. **Memory and disk alarms.** When an alarm fires, RabbitMQ blocks publishers. From the app side this looks like publishes hanging.

The `rabbitmq_prometheus` plugin exposes all of this on port 15692. Alert on queue depth growth rate and consumer count, not just absolute depth: 50,000 messages that drain in a minute are fine, 500 that never move are not.

## The short version

- Producers publish to exchanges, bindings route to queues.
- Manual acks, sensible prefetch, idempotent consumers.
- Dead letter everything that fails, and alert on the DLQ.
- Quorum queues by default, three replicas across zones, a PDB, and heartbeats on.

Once I had that model, the management UI stopped being a wall of numbers. It became a picture of where messages were piling up and why.
