"""Run the pinned Resolve MCP under Python's network audit hooks."""
import runpy
import socket
import sys
from pathlib import Path


def deny_network(event, arguments):
    # On Windows asyncio implements its internal wakeup pipe via a socketpair.
    # Permit only the stdlib fallback's numeric loopback connection.
    if event == "socket.connect" and sys._getframe(1).f_code is getattr(socket.socketpair, "__code__", None):
        address = arguments[1]
        if isinstance(address, tuple) and address and address[0] in {"127.0.0.1", "::1"}:
            return
    if event in {
        "socket.connect",
        "socket.sendto",
        "socket.sendmsg",
        "socket.getaddrinfo",
        "socket.gethostbyname",
        "socket.gethostbyaddr",
        "socket.getnameinfo",
    }:
        raise PermissionError("NETWORK_DENIED")


entry = Path(sys.argv[1]).resolve()
sys.argv = sys.argv[1:]
sys.path.insert(0, str(entry.parent))
sys.addaudithook(deny_network)
runpy.run_path(str(entry), run_name="__main__")
