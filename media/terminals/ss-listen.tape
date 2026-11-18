Output public/media/terminals/ss-listen.mp4
Output public/media/terminals/ss-listen.webm
Output media/terminals/out/ss-listen.txt
Source media/terminals/_settings.tape
Set Height 600
Hide
Type "kubectl config use-context kind-devlog >/dev/null && POD=$(kubectl -n shop get pod -l app=api -o name | head -1) && clear" Enter
Show
Type "kubectl -n shop debug -it $POD --image=nicolaka/netshoot --target=api -- sh -c 'sleep 2; ss -ltn' 2>/dev/null" Sleep 400ms Enter
Sleep 9s
