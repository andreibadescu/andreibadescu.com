Output public/media/terminals/nc-results.mp4
Output public/media/terminals/nc-results.webm
Output media/terminals/out/nc-results.txt
Source media/terminals/_settings.tape
Set Height 630
Hide
Type "kubectl config use-context kind-devlog >/dev/null && clear" Enter
Show
Type "kubectl -n shop exec toolbox -- nc -vz -w 3 redis 6379" Sleep 400ms Enter
Sleep 3s
Type "kubectl -n shop exec toolbox -- nc -vz -w 3 api 81" Sleep 400ms Enter
Sleep 5s
Type "kubectl -n shop exec toolbox -- nc -vz -w 3 10.20.0.9 5432" Sleep 400ms Enter
Sleep 6s
