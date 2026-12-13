import pytest

from app import ratelimit


@pytest.fixture(autouse=True)
def fresh_rate_limits():
    """Rate limits are process-wide: start every test with none used."""
    ratelimit.reset_all()
    yield
    ratelimit.reset_all()
