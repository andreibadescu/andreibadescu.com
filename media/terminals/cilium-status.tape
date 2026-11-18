Output public/media/terminals/cilium-status.mp4
Output public/media/terminals/cilium-status.webm
Output media/terminals/out/cilium-status.txt
Source media/terminals/_settings.tape
Set Height 600
Hide
Type "kubectl config use-context kind-devlog >/dev/null && clear" Enter
Show
Type "kubectl get nodes" Sleep 400ms Enter
Sleep 2s
Type "cilium status | grep -E 'Cilium:|Operator:|Envoy|Hubble Relay|Cluster Pods'" Sleep 400ms Enter
Sleep 4s
