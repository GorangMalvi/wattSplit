"""
Small in-memory rate limits (one server process, like voice.allow).

They stop one account or address from guessing join codes, mass-sending
invite emails or creating households in a loop. Counts reset on restart,
which is fine for this purpose.
"""
from __future__ import annotations

import os
import threading
import time
from typing import Dict, List, Optional

from fastapi import HTTPException, Request

MAX_KEYS = 10_000  # bounded memory even if someone rotates addresses


class Limiter:
    def __init__(self, limit: int, window_seconds: float):
        self.limit = limit
        self.window = window_seconds
        self._hits: Dict[str, List[float]] = {}
        self._lock = threading.Lock()

    def allow(self, key: str) -> bool:
        """Count one attempt for ``key``; False once it is over the limit for the window."""
        now = time.monotonic()
        with self._lock:
            if len(self._hits) >= MAX_KEYS and key not in self._hits:
                self._prune(now)
                if len(self._hits) >= MAX_KEYS:
                    return False
            hits = [t for t in self._hits.get(key, []) if now - t < self.window]
            if len(hits) >= self.limit:
                self._hits[key] = hits
                return False
            hits.append(now)
            self._hits[key] = hits
            return True

    def _prune(self, now: float) -> None:
        self._hits = {k: v for k, v in self._hits.items() if v and now - v[-1] < self.window}

    def reset(self) -> None:
        with self._lock:
            self._hits.clear()


HOUR, DAY = 3600, 86400

# Joining with a code (household join code or personal invite code), per login.
join_attempts = Limiter(10, 10 * 60)
# Invite link lookups (no sign-in), per address, and in total as a backstop.
invite_lookups = Limiter(30, 10 * 60)
invite_lookups_total = Limiter(600, 10 * 60)
# Invite emails, per owner login.
invite_emails = Limiter(20, DAY)
# New households, per login.
household_creates = Limiter(10, DAY)
# New join codes, per household.
join_code_changes = Limiter(10, HOUR)

ALL = [join_attempts, invite_lookups, invite_lookups_total, invite_emails, household_creates, join_code_changes]


def client_ip(request: Request) -> str:
    """
    The caller's address. Behind Cloudflare (TRUST_CF_CONNECTING_IP=1, only set
    where the server accepts connections from Cloudflare alone) it is the
    CF-Connecting-IP header. Otherwise the proxy appends the address it saw to
    X-Forwarded-For, so the last entry is the one a client can't forge.
    """
    if os.environ.get("TRUST_CF_CONNECTING_IP", "").strip() == "1":
        cf_ip = request.headers.get("cf-connecting-ip", "").strip()
        if cf_ip:
            return cf_ip
    forwarded = request.headers.get("x-forwarded-for", "")
    last: Optional[str] = forwarded.split(",")[-1].strip() if forwarded else None
    return last or (request.client.host if request.client else "unknown")


def check(limiter: Limiter, key: str, message: str = "Too many attempts. Wait a while and try again.") -> None:
    if not limiter.allow(key):
        raise HTTPException(status_code=429, detail=message)


def reset_all() -> None:
    for limiter in ALL:
        limiter.reset()
