Output public/media/terminals/bpftrace-exec.mp4
Output public/media/terminals/bpftrace-exec.webm
Output media/terminals/out/bpftrace-exec.txt
Source media/terminals/_settings.tape
Set FontSize 21
Set Height 720
Hide
Type "clear" Enter
Show
Type `colima ssh -- sudo bpftrace -e 'tracepoint:sched:sched_process_exec { printf("%-8d %s\n", pid, comm); }'` Sleep 400ms Enter
Sleep 9s
Ctrl+C
Sleep 2s
