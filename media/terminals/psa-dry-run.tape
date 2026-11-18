Output public/media/terminals/psa-dry-run.mp4
Output public/media/terminals/psa-dry-run.webm
Output media/terminals/out/psa-dry-run.txt
Source media/terminals/_settings.tape
Set FontSize 21
Set Height 630
Hide
Type "kubectl config use-context kind-devlog >/dev/null && POD=$(kubectl -n shop get pod -l app=api -o name | head -1) && clear" Enter
Show
Type "kubectl label --dry-run=server --overwrite ns shop pod-security.kubernetes.io/enforce=restricted" Sleep 400ms Enter
Sleep 5s
