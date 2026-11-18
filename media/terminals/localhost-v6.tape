Output public/media/terminals/localhost-v6.mp4
Output public/media/terminals/localhost-v6.webm
Output media/terminals/out/localhost-v6.txt
Source media/terminals/_settings.tape
Set Height 720
Hide
Type "set +m; kubectl config use-context kind-devlog >/dev/null && (kubectl -n shop exec toolbox -- python3 -m http.server 9090 --bind 127.0.0.1 >/dev/null 2>&1 &) && sleep 3 && clear" Enter
Sleep 5s
Show
Type "kubectl -n shop exec toolbox -- getent ahosts localhost" Sleep 400ms Enter
Sleep 2s
Type "kubectl -n shop exec toolbox -- curl -6 -sS -m 3 http://localhost:9090/ -o /dev/null" Sleep 400ms Enter
Sleep 4s
Type "kubectl -n shop exec toolbox -- curl -4 -sS -m 3 http://localhost:9090/ -o /dev/null -w '%{http_code}\n'" Sleep 400ms Enter
Sleep 4s
