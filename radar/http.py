"""Tiny HTTP helpers on top of the standard library (no pip install needed)."""
import gzip
import json
import threading
import time
from urllib.error import HTTPError
from urllib.parse import urljoin, urlparse
from urllib.request import Request, urlopen

UA = ("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/129.0 Safari/537.36")
TIMEOUT = 25

# Shared platforms that rate-limit by IP: few requests at a time and a short pause after each one.
_POLITE = {"myworkdayjobs.com": (threading.BoundedSemaphore(3), 0.5)}
# Once one site (one host: one firm's board) answers "429 Too Many Requests" a few times, stop asking it for the
# rest of the run. Counted per host, not per platform: one firm saying "slow down" must not pause the others.
_429 = {}
THROTTLE_AFTER = 3


class Throttled(Exception):
    pass


class Blocked(Exception):
    """The site put an anti-robot check (Cloudflare challenge) in front of its job board: we don't try to get past it."""


def throttled():
    """Sites that asked us to slow down during this run."""
    return [h for h, n in _429.items() if n >= THROTTLE_AFTER]


def _platform(url):
    host = (urlparse(url).hostname or "").lower()
    return next((p for p in _POLITE if host == p or host.endswith("." + p)), None)


def _request(url, data=None, headers=None, method=None, retries=2):
    h = {"User-Agent": UA, "Accept-Language": "en-GB,en;q=0.9,fr;q=0.8", "Accept-Encoding": "gzip"}
    h.update(headers or {})
    body = None
    if data is not None:
        body = json.dumps(data).encode() if not isinstance(data, bytes) else data
        h.setdefault("Content-Type", "application/json")
    last = None
    plat = _platform(url)
    host = (urlparse(url).hostname or "").lower()
    for attempt in range(retries + 1):
        if _429.get(host, 0) >= THROTTLE_AFTER:
            raise Throttled(f"429 {host} demande de ralentir : en pause")
        try:
            if plat:
                sem, gap = _POLITE[plat]
                with sem:
                    r = urlopen(Request(url, data=body, headers=h, method=method), timeout=TIMEOUT)
                    raw = r.read()
                    time.sleep(gap)
            else:
                r = urlopen(Request(url, data=body, headers=h, method=method), timeout=TIMEOUT)
                raw = r.read()
            if r.headers.get("Content-Encoding") == "gzip":
                raw = gzip.decompress(raw)
            return raw.decode(r.headers.get_content_charset() or "utf-8", "replace")
        except HTTPError as e:
            last = e
            if e.headers.get("Cf-Mitigated") == "challenge":
                raise Blocked("protégé par une vérification anti-robot (Cloudflare) : en pause")
            if e.code == 308 and e.headers.get("Location") and data is None:  # Python 3.9 doesn't follow 308
                url = urljoin(url, e.headers["Location"])
                continue
            if e.code in (400, 401, 403, 404, 405, 410, 422):
                break  # no point retrying
            if e.code == 429:  # rate limited: don't insist, the scan loop puts the source on pause
                _429[host] = _429.get(host, 0) + 1
                break
        except Exception as e:  # timeouts, resets...
            last = e
        time.sleep(1.5 * (attempt + 1))
    raise last


def get_text(url, headers=None):
    return _request(url, headers=headers)


def get_json(url, headers=None):
    h = {"Accept": "application/json"}
    h.update(headers or {})
    return json.loads(_request(url, headers=h))


def post_json(url, data, headers=None):
    h = {"Accept": "application/json"}
    h.update(headers or {})
    return json.loads(_request(url, data=data, headers=h, method="POST"))
