#!/usr/bin/env bash
# Deletes the lab cluster and stops the VM.
set -euo pipefail
kind delete cluster --name devlog || true
colima stop || true
