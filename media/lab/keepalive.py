# Opens two idle connections to redis: one with TCP keepalive (60s idle), one without. Runs for 5 minutes.
import socket, time
plain = socket.create_connection(('redis', 6379))
ka = socket.create_connection(('redis', 6379))
ka.setsockopt(socket.SOL_SOCKET, socket.SO_KEEPALIVE, 1)
ka.setsockopt(socket.IPPROTO_TCP, socket.TCP_KEEPIDLE, 60)
ka.setsockopt(socket.IPPROTO_TCP, socket.TCP_KEEPINTVL, 10)
ka.setsockopt(socket.IPPROTO_TCP, socket.TCP_KEEPCNT, 3)
time.sleep(300)
