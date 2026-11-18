Output public/media/terminals/rollout-canary.mp4
Output public/media/terminals/rollout-canary.webm
Output media/terminals/out/rollout-canary.txt
Source media/terminals/_settings.tape
Set FontSize 21
Set Height 1000
Hide
Type "kubectl config use-context kind-devlog >/dev/null && kubectl argo rollouts set image shop shop=argoproj/rollouts-demo:blue -n rollouts-demo >/dev/null && kubectl argo rollouts promote shop -n rollouts-demo --full >/dev/null; sleep 25; clear" Enter
Sleep 28s
Show
Type "kubectl argo rollouts set image shop shop=argoproj/rollouts-demo:yellow -n rollouts-demo" Sleep 400ms Enter
Sleep 10s
Type "kubectl argo rollouts get rollout shop -n rollouts-demo | head -32" Sleep 400ms Enter
Sleep 7s
