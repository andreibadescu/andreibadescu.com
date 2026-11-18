Output public/media/terminals/hubble-drops.mp4
Output public/media/terminals/hubble-drops.webm
Output media/terminals/out/hubble-drops.txt
Source media/terminals/_settings.tape
Set FontSize 20
Set Height 780
Hide
Type "kubectl config use-context kind-devlog >/dev/null && kubectl apply -f media/lab/policy-api.yaml >/dev/null && (cilium hubble port-forward >/dev/null 2>&1 &) && sleep 4 && clear" Enter
Sleep 6s
Show
Type `kubectl -n shop exec toolbox -- curl -s -m 3 http://api/ ; echo "curl exit code: $?"` Sleep 400ms Enter
Sleep 5s
Type "hubble observe -n shop --verdict DROPPED --last 3" Sleep 400ms Enter
Sleep 5s
