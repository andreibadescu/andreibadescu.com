Output public/media/terminals/anti-affinity-pending.mp4
Output public/media/terminals/anti-affinity-pending.webm
Output media/terminals/out/anti-affinity-pending.txt
Source media/terminals/_settings.tape
Set FontSize 21
Set Height 720
Hide
Type "kubectl config use-context kind-devlog >/dev/null && kubectl apply -f media/lab/zonal.yaml >/dev/null && sleep 20 && clear" Enter
Sleep 22s
Show
Type "kubectl -n shop get pods -l app=zonal -o custom-columns=NAME:.metadata.name,STATUS:.status.phase,NODE:.spec.nodeName" Sleep 400ms Enter
Sleep 3s
Type "kubectl -n shop get events --field-selector reason=FailedScheduling -o custom-columns=MESSAGE:.message | tail -1" Sleep 400ms Enter
Sleep 5s
