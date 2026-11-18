Output public/media/terminals/keepalive-ss.mp4
Output public/media/terminals/keepalive-ss.webm
Output media/terminals/out/keepalive-ss.txt
Source media/terminals/_settings.tape
Set FontSize 21
Set Height 600
Hide
Type "kubectl config use-context kind-devlog >/dev/null && kubectl -n shop cp media/lab/keepalive.py toolbox:/tmp/keepalive.py && (kubectl -n shop exec toolbox -- python3 /tmp/keepalive.py >/dev/null 2>&1 &) && sleep 4 && clear" Enter
Sleep 7s
Show
Type "kubectl -n shop exec toolbox -- ss -tno '( dport = :6379 )'" Sleep 400ms Enter
Sleep 5s
