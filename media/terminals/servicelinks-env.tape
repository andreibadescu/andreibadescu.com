Output public/media/terminals/servicelinks-env.mp4
Output public/media/terminals/servicelinks-env.webm
Output media/terminals/out/servicelinks-env.txt
Source media/terminals/_settings.tape
Set Height 660
Hide
Type "kubectl config use-context kind-devlog >/dev/null && kubectl create ns preview >/dev/null 2>&1; for i in $(seq 1 60); do kubectl -n preview create service clusterip svc-$i --tcp=80:80 >/dev/null 2>&1; done; kubectl -n preview create service clusterip redis --tcp=6379:6379 >/dev/null 2>&1; kubectl -n preview run app --image=busybox:1.36 --restart=Never -- sleep 3600 >/dev/null 2>&1; kubectl -n preview wait --for=condition=Ready pod/app --timeout=120s >/dev/null; clear" Enter
Sleep 60s
Show
Type "kubectl -n preview exec app -- sh -c 'env | grep -c _SERVICE_HOST'" Sleep 400ms Enter
Sleep 3s
Type "kubectl -n preview exec app -- sh -c 'env | grep ^REDIS_PORT'" Sleep 400ms Enter
Sleep 4s
