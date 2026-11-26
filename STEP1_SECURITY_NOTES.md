# Step 1: sample reviews, spam limits, CORS

## What changed
- **Sample reviews removed.** The demo reviews are no longer created. On startup any old demo review
  (`is_sample = true`) is deleted, and the public reviews list also hides them. Only real reviews from
  KYC-verified buyers, approved by admin, are shown.
- **Rate limits** (per IP, new file `backend/ratelimit.py`), returning HTTP 429 with a Retry-After header:
  - orders: 10 per 10 minutes
  - contact enquiries: 5 per 10 minutes
  - reviews: 5 per hour
  - registration: 10 per hour
  - PIN lookup: 60 per minute
- **CORS locked down.** Credentials are off (the site sends a login token in a header, not cookies), and only
  the methods and headers the site uses are allowed. A warning is logged until you set the domain below.
- **Login lockout** now uses the same safer IP detection.

## Settings to add in `backend/.env` (or the host's environment)
    CORS_ORIGINS=https://yourdomain.com,https://www.yourdomain.com
    TRUSTED_PROXY_COUNT=1      # number of reverse proxies in front of the API; 0 if none

Until CORS_ORIGINS is set it stays open to all sites (so nothing breaks), and a warning is logged.

## Limits of the rate limiter
It is kept in memory: it resets when the server restarts, and each server process counts separately.
It stops floods and casual spam, but not a determined attacker. For stronger protection add a CAPTCHA
(for example Cloudflare Turnstile) on the order and contact forms, and a shared store such as Redis.
