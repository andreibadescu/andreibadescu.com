Output public/media/terminals/kubeadm-certs.mp4
Output public/media/terminals/kubeadm-certs.webm
Output media/terminals/out/kubeadm-certs.txt
Source media/terminals/_settings.tape
Set FontSize 20
Set Height 960
Hide
Type "kubectl config use-context kind-devlog >/dev/null && POD=$(kubectl -n shop get pod -l app=api -o name | head -1) && clear" Enter
Show
Type "docker exec devlog-control-plane ls /etc/kubernetes/manifests" Sleep 400ms Enter
Sleep 2s
Type "docker exec devlog-control-plane kubeadm certs check-expiration 2>/dev/null | sed -n '3,22p'" Sleep 400ms Enter
Sleep 6s
