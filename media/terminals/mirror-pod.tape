Output public/media/terminals/mirror-pod.mp4
Output public/media/terminals/mirror-pod.webm
Output media/terminals/out/mirror-pod.txt
Source media/terminals/_settings.tape
Set FontSize 22
Set Height 660
Hide
Type "kubectl config use-context kind-devlog >/dev/null && sleep 75 && clear" Enter
Sleep 77s
Show
Type "kubectl -n kube-system get pod kube-apiserver-devlog-control-plane" Sleep 400ms Enter
Sleep 2s
Type "kubectl -n kube-system delete pod kube-apiserver-devlog-control-plane --wait=false" Sleep 400ms Enter
Sleep 3s
Type "kubectl -n kube-system get pod kube-apiserver-devlog-control-plane" Sleep 400ms Enter
Sleep 2s
Hide
Type "sleep 70" Enter
Sleep 72s
Show
Type "# about 70 seconds later" Enter
Type "kubectl -n kube-system get pod kube-apiserver-devlog-control-plane" Sleep 400ms Enter
Sleep 4s
