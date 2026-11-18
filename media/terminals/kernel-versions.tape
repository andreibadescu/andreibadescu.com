Output public/media/terminals/kernel-versions.mp4
Output public/media/terminals/kernel-versions.webm
Output media/terminals/out/kernel-versions.txt
Source media/terminals/_settings.tape
Set Height 450
Hide
Type "kubectl config use-context kind-devlog >/dev/null && POD=$(kubectl -n shop get pod -l app=api -o name | head -1) && clear" Enter
Show
Type "kubectl get nodes -o custom-columns=NAME:.metadata.name,OS:.status.nodeInfo.osImage,KERNEL:.status.nodeInfo.kernelVersion" Sleep 400ms Enter
Sleep 4s
