import os
from collections import OrderedDict, deque
from functools import lru_cache
from ipaddress import ip_address, ip_network
from math import ceil
from threading import Lock
from time import monotonic

from app.exceptions import RateLimitError


DEFAULT_TRUSTED_PROXIES = "127.0.0.1/32,172.16.0.0/12,10.0.0.0/8"


@lru_cache(maxsize=1)
def _trusted_networks(value):
    return tuple(ip_network(cidr.strip()) for cidr in value.split(",") if cidr.strip())


def client_ip(request):
    peer = request.client.host if request.client else "unknown"
    # Uvicorn can assign port 0 to a client derived from forwarding headers.
    # Do not reinterpret those headers when that marker is present.
    if request.client is None or request.client.port == 0:
        return peer
    try:
        address = ip_address(peer)
    except ValueError:
        return peer
    if any(address in network for network in _trusted_networks(
        os.getenv("TRUSTED_PROXIES", DEFAULT_TRUSTED_PROXIES),
    )):
        for candidate in (
            request.headers.get("CF-Connecting-IP", ""),
            request.headers.get("X-Forwarded-For", "").split(",", 1)[0],
        ):
            try:
                return str(ip_address(candidate.strip()))
            except ValueError:
                continue
    return str(address)


class AuthRateLimiter:
    def __init__(self):
        self.requests = OrderedDict()
        self.lock = Lock()

    def check(self, path, ip):
        key = (path, ip)
        with self.lock:
            now = monotonic()
            cutoff = now - 60
            while self.requests and next(iter(self.requests.values()))[-1] <= cutoff:
                self.requests.popitem(last=False)
            recent = self.requests.setdefault(key, deque())
            while recent and recent[0] <= cutoff:
                recent.popleft()
            if len(recent) >= 10:
                raise RateLimitError(ceil(recent[0] - cutoff))
            recent.append(now)
            self.requests.move_to_end(key)