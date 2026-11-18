Output public/media/terminals/lsns-pod.mp4
Output public/media/terminals/lsns-pod.webm
Output media/terminals/out/lsns-pod.txt
Source media/terminals/_settings.tape
Set FontSize 21
Set Height 660
Hide
Type "kubectl config use-context kind-devlog >/dev/null && POD=$(kubectl -n shop get pod -l app=api -o name | head -1) && clear" Enter
Show
Type `docker exec devlog-worker sh -c 'lsns -p $(ps -eo pid,args | awk "/nginx: master/ {print \$1; exit}")'` Sleep 400ms Enter
Sleep 4s
