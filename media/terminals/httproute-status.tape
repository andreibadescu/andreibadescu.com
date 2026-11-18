Output public/media/terminals/httproute-status.mp4
Output public/media/terminals/httproute-status.webm
Output media/terminals/out/httproute-status.txt
Source media/terminals/_settings.tape
Set FontSize 21
Set Height 540
Hide
Type "kubectl config use-context kind-devlog >/dev/null && kubectl apply -f media/lab/gateway.yaml >/dev/null && sleep 8 && clear" Enter
Sleep 10s
Show
Type `kubectl -n shop get httproute shop -o jsonpath='{range .status.parents[*].conditions[*]}{.type}={.status} {.reason}{"\n"}{end}'` Sleep 400ms Enter
Sleep 4s
