"""
Supabase Auth: verify the access token the frontend sends as a Bearer header.

Supports both Supabase JWT setups:
- JWT signing keys (default for new projects, ES256/RS256): verified against
  the project's public JWKS endpoint, no secret needed.
- Legacy shared secret (HS256): set SUPABASE_JWT_SECRET.
"""
from __future__ import annotations

import logging
import os
from functools import lru_cache

import jwt
from fastapi import Depends, Header, HTTPException, status


ASYMMETRIC_ALGS = ["ES256", "RS256"]
log = logging.getLogger("uvicorn.error")


def _supabase_url() -> str:
    url = os.environ.get("SUPABASE_URL", "").rstrip("/")
    if not url:
        raise RuntimeError("SUPABASE_URL is not set")
    return url


@lru_cache(maxsize=1)
def _jwks_client() -> jwt.PyJWKClient:
    return jwt.PyJWKClient(f"{_supabase_url()}/auth/v1/.well-known/jwks.json", cache_keys=True)


def verify_token(token: str) -> dict:
    """Return the token's claims, or raise ``jwt.PyJWTError``."""
    alg = jwt.get_unverified_header(token).get("alg")
    if alg == "HS256":
        secret = os.environ.get("SUPABASE_JWT_SECRET", "")
        if not secret:
            raise jwt.InvalidTokenError("HS256 token but SUPABASE_JWT_SECRET is not set")
        key, algorithms = secret, ["HS256"]
    elif alg in ASYMMETRIC_ALGS:
        key, algorithms = _jwks_client().get_signing_key_from_jwt(token).key, ASYMMETRIC_ALGS
    else:
        raise jwt.InvalidTokenError(f"Unsupported token algorithm: {alg}")

    return jwt.decode(
        token,
        key,
        algorithms=algorithms,
        audience="authenticated",
        issuer=f"{_supabase_url()}/auth/v1",
    )


def current_claims(authorization: str | None = Header(None)) -> dict:
    """FastAPI dependency: the signed-in user's verified token claims."""
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Not signed in")
    try:
        claims = verify_token(authorization[7:].strip())
    except (jwt.PyJWTError, ValueError, TypeError, KeyError, RecursionError) as exc:
        # A malformed token can make the JWT library raise more than PyJWTError.
        # The reason stays in the server log; the caller only learns it was refused.
        log.info("Rejected access token: %s", type(exc).__name__)
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid session")
    if not isinstance(claims.get("sub"), str) or not claims["sub"]:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid session")
    return claims


def current_user_id(claims: dict = Depends(current_claims)) -> str:
    """FastAPI dependency: the signed-in user's id (``sub`` claim)."""
    return claims["sub"]
