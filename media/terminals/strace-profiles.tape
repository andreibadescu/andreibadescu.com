Output public/media/terminals/strace-profiles.mp4
Output public/media/terminals/strace-profiles.webm
Output media/terminals/out/strace-profiles.txt
Source media/terminals/_settings.tape
Set FontSize 21
Set Height 900
Hide
Type "kubectl config use-context kind-devlog >/dev/null && POD=$(kubectl -n shop get pod -l app=api -o name | head -1) && clear" Enter
Show
Type "kubectl -n shop debug -it $POD --image=alpine:3.20 --target=api --profile=baseline -- sh -c 'sleep 1; apk add -q strace; strace -p 1' 2>/dev/null" Sleep 400ms Enter
Sleep 14s
Type "kubectl -n shop debug -it $POD --image=alpine:3.20 --target=api --profile=general -- sh -c 'sleep 1; apk add -q strace; timeout 3 strace -p 1' 2>/dev/null" Sleep 400ms Enter
Sleep 16s
