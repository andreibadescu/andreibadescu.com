Output public/media/terminals/endpointslices.mp4
Output public/media/terminals/endpointslices.webm
Output media/terminals/out/endpointslices.txt
Source media/terminals/_settings.tape
Set Height 450
Hide
Type "kubectl config use-context kind-devlog >/dev/null && POD=$(kubectl -n shop get pod -l app=api -o name | head -1) && clear" Enter
Show
Type "kubectl -n shop get endpointslices -l kubernetes.io/service-name=api" Sleep 400ms Enter
Sleep 4s
