Output public/media/terminals/tcpdump-pod.mp4
Output public/media/terminals/tcpdump-pod.webm
Output media/terminals/out/tcpdump-pod.txt
Source media/terminals/_settings.tape
Set FontSize 20
Set Height 780
Hide
Type "kubectl config use-context kind-devlog >/dev/null && POD=$(kubectl -n shop get pod -l app=api -o name | head -1) && clear" Enter
Show
Type "kubectl -n shop debug -it $POD --image=nicolaka/netshoot --target=api -- tcpdump -i eth0 -nn -c 6 tcp port 80 2>/dev/null" Sleep 400ms Enter
Sleep 16s
