Output public/media/terminals/kubectl-dry-run.mp4
Output public/media/terminals/kubectl-dry-run.webm
Output media/terminals/out/kubectl-dry-run.txt
Source media/terminals/_settings.tape
Set Height 780
Hide
Type "kubectl config use-context kind-devlog >/dev/null && POD=$(kubectl -n shop get pod -l app=api -o name | head -1) && clear" Enter
Show
Type "kubectl create deploy web --image=nginx:1.27 --replicas=3 --dry-run=client -o yaml | head -16" Sleep 400ms Enter
Sleep 5s
