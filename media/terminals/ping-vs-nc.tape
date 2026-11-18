Output public/media/terminals/ping-vs-nc.mp4
Output public/media/terminals/ping-vs-nc.webm
Output media/terminals/out/ping-vs-nc.txt
Source media/terminals/_settings.tape
Set Height 630
Hide
Type "kubectl config use-context kind-devlog >/dev/null && clear" Enter
Show
Type "kubectl -n shop exec toolbox -- ping -c 3 -W 1 redis" Sleep 400ms Enter
Sleep 6s
Type "kubectl -n shop exec toolbox -- nc -vz -w 3 redis 6379" Sleep 400ms Enter
Sleep 4s
