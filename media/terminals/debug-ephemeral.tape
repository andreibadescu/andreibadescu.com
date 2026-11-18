Output public/media/terminals/debug-ephemeral.mp4
Output public/media/terminals/debug-ephemeral.webm
Output media/terminals/out/debug-ephemeral.txt
Source media/terminals/_settings.tape
Set FontSize 21
Set Height 780
Hide
Type "kubectl config use-context kind-devlog >/dev/null && POD=$(kubectl -n shop get pod -l app=api -o name | head -1) && clear" Enter
Show
Type "kubectl -n shop debug -it $POD --image=busybox:1.36 --target=api -- sh -c 'sleep 2; ps; ls /proc/1/root/etc/nginx/' 2>/dev/null" Sleep 400ms Enter
Sleep 10s
