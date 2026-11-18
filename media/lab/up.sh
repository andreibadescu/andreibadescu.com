#!/usr/bin/env bash
# Creates the local lab used to record terminal sessions and capture UI screenshots for the devlog.
# Needs colima, docker, kind, helm, kubectl, cilium (all from Homebrew). Safe to re-run.
set -euo pipefail
cd "$(dirname "$0")"

colima status >/dev/null 2>&1 || colima start --cpu 8 --memory 14 --disk 80 --vm-type vz --mount-type virtiofs
kind get clusters | grep -qx devlog || kind create cluster --config kind.yaml
kubectl config use-context kind-devlog

# Gateway API CRDs first, so Cilium enables its Gateway API controller.
# Cilium 1.20 needs the Gateway API v1 resources, TLSRoute included (standard channel of current releases).
kubectl apply --server-side --force-conflicts -f https://github.com/kubernetes-sigs/gateway-api/releases/latest/download/standard-install.yaml

if ! kubectl -n kube-system get ds cilium >/dev/null 2>&1; then
  cilium install \
    --set kubeProxyReplacement=true \
    --set k8sServiceHost=devlog-control-plane --set k8sServicePort=6443 \
    --set hubble.relay.enabled=true --set hubble.ui.enabled=true \
    --set gatewayAPI.enabled=true
fi
cilium status --wait

kubectl get ns argo-rollouts >/dev/null 2>&1 || kubectl create namespace argo-rollouts
kubectl apply -n argo-rollouts --server-side --force-conflicts -f https://github.com/argoproj/argo-rollouts/releases/latest/download/install.yaml
kubectl get ns argocd >/dev/null 2>&1 || kubectl create namespace argocd
kubectl apply -n argocd --server-side --force-conflicts -f https://raw.githubusercontent.com/argoproj/argo-cd/stable/manifests/install.yaml

helm repo add prometheus-community https://prometheus-community.github.io/helm-charts >/dev/null
helm repo update >/dev/null
helm upgrade --install monitoring prometheus-community/kube-prometheus-stack -n monitoring --create-namespace \
  --set grafana.adminPassword=devlog --wait --timeout 10m

kubectl -n argo-rollouts rollout status deploy/argo-rollouts --timeout=5m
kubectl apply -f demo.yaml
kubectl -n shop rollout status deploy/api --timeout=5m
echo "Lab ready."
