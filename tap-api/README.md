# TikTok Shop Affiliate Partner (TAP) API

Replaces the manual CSV export for `tap-links.csv` / `tap-products.csv` (see
root `CLAUDE.md`) with a direct feed from TikTok Shop's Affiliate Partner
APIs, once an app exists in Partner Center.

This is **partner authorization**, not seller authorization — TikTok Shop
only exposes this flow for the "Seller and Scalable Creator Match-Up (TAP)"
partner category. Don't follow seller/shop-owner onboarding docs; the auth
domains, scopes, and cipher step below are partner-specific.

Source: https://partner.tiktokshop.com/docv2/page/partner-authorization-guide,
https://partner.tiktokshop.com/docv2/page/sign-your-api-request,
https://partner.tiktokshop.com/docv2/page/common-parameters,
https://partner.tiktokshop.com/docv2/page/methods-and-endpoints

## What has to be true before this works

1. TABOOST must be **enrolled as a partner in "Seller and Scalable Creator
   Match-Up (TAP)"** in Partner Center. No app config gets around this — if
   enrollment hasn't happened, authorization will fail regardless of what the
   app looks like. Confirm this with Marco first.
2. The app (Custom, created under Marco's developer account) must have
   **partner API scopes enabled** — look for scope keys that start with
   `partner` under App & Service > Manage > Manage API. "Affiliate" is not
   the literal label to search for.
3. US and ROW are separate Partner Centers with non-shared credentials. If
   TABOOST operates in both, that's two apps, two App Key/Secret pairs, two
   `.env` files.

## Setup

1. `cp tap-api/.env.example tap-api/.env` and fill in `TAP_APP_KEY`,
   `TAP_APP_SECRET`, `TAP_SERVICE_ID` (all from the app's detail page in
   Partner Center) and `TAP_REGION` (`us` or `row`).
2. `node tap-api/authorize.js link` — prints the authorization URL. Open it,
   log in as the partner, and **select "Seller and Scalable Creator Match-Up
   (TAP)"** on the authorization page (the doc calls this out explicitly —
   picking the wrong category here is the single easiest way to end up
   authorized for the wrong thing).
3. TikTok Shop redirects to the app's configured redirect URL with `?code=...`.
   Grab that code and run:
   `node tap-api/authorize.js exchange <auth_code>`
   This exchanges the code for an access/refresh token, saves them to
   `tap-api/.tokens.json` (gitignored — never commit it), and fetches the
   authorized category asset's `cipher`, which every TAP API call needs.
4. Access tokens expire. When they do, `node tap-api/authorize.js refresh`
   gets a new one using the stored refresh token. If the refresh token itself
   expires or the partner revokes authorization, go back to step 2.

## Files

| File | Purpose |
|---|---|
| `config.js` | Loads `.env`, validates required vars, picks the region's auth domain |
| `sign.js` | HMAC-SHA256 request signing, per TikTok Shop's documented algorithm |
| `client.js` | Signed request wrapper for Affiliate Partner API calls |
| `auth.js` | Authorization link, token exchange/refresh, category assets lookup |
| `token-store.js` | Reads/writes `.tokens.json` |
| `authorize.js` | CLI: `link` / `exchange <code>` / `refresh` |

## Not built yet

The auth module above is built against the documented contract and should
work as-is once real credentials exist. What's **not** written is the actual
data-pulling layer — the specific TAP endpoints for affiliate orders/GMV/
commissions, and the mapping from their response shape into the
`accounts[].tap*` / `accountsHistory[].gmv` fields in `js/shop-data.js`
(schema in root `CLAUDE.md`). That needs real API responses to map against —
guessing the payload shape instead of checking a live response would just
move the risk of being wrong from "no integration" to "silently wrong
numbers on the dashboard," which is worse. Once `authorize.js exchange`
succeeds and the `category_assets` cipher comes back, bring that cipher and
I'll build the fetch-and-map layer against real responses.
