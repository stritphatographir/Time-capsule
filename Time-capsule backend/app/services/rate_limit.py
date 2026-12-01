from collections import OrderedDict, deque
from math import ceil
from threading import Lock
from time import monotonic

from app.exceptions import RateLimitError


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