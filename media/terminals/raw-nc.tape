Output public/media/terminals/raw-nc.mp4
Output public/media/terminals/raw-nc.webm
Output media/terminals/out/raw-nc.txt
Source media/terminals/_settings.tape
Set Height 540
Hide
Type "kubectl config use-context kind-devlog >/dev/null && clear" Enter
Show
Type `kubectl -n shop exec toolbox -- sh -c "printf 'PING\r\n' | nc -w 2 redis 6379"` Sleep 400ms Enter
Sleep 3s
Type `kubectl -n shop exec toolbox -- sh -c "printf 'INFO server\r\n' | nc -w 2 redis 6379 | head -5"` Sleep 400ms Enter
Sleep 4s
