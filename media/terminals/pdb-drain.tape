Output public/media/terminals/pdb-drain.mp4
Output public/media/terminals/pdb-drain.webm
Output media/terminals/out/pdb-drain.txt
Source media/terminals/_settings.tape
Set FontSize 21
Set Height 840
Hide
Type "kubectl config use-context kind-devlog >/dev/null && kubectl -n shop create pdb redis --selector=app=redis --min-available=1 --dry-run=client -o yaml | kubectl apply -f - >/dev/null && NODE=$(kubectl -n shop get pod -l app=redis -o jsonpath='{.items[0].spec.nodeName}') && clear" Enter
Show
Type "kubectl -n shop get pdb" Sleep 400ms Enter
Sleep 2s
Type "kubectl drain $NODE --ignore-daemonsets --delete-emptydir-data --pod-selector=app=redis --timeout=15s" Sleep 400ms Enter
Sleep 20s
Hide
Type "kubectl uncordon $NODE >/dev/null" Enter
