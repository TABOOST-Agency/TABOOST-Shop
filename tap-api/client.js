const { getConfig } = require('./config');
const { signRequest } = require('./sign');

// Calls a signed TikTok Shop Affiliate Partner API endpoint.
// `path` is the full request path, e.g. "/authorization/202405/category_assets".
// Per https://partner.tiktokshop.com/docv2/page/common-parameters and
// https://partner.tiktokshop.com/docv2/page/sign-your-api-request
async function signedRequest({ method = 'GET', path: reqPath, query = {}, body = null, accessToken }) {
    const config = getConfig();
    const timestamp = Math.floor(Date.now() / 1000);

    const fullQuery = { ...query, app_key: config.appKey, timestamp };
    const bodyString = body ? JSON.stringify(body) : '';

    const sign = signRequest({
        path: reqPath,
        query: fullQuery,
        body: bodyString,
        secret: config.appSecret,
    });

    const url = new URL(config.shopApiBase + reqPath);
    for (const [key, value] of Object.entries(fullQuery)) {
        url.searchParams.set(key, value);
    }
    url.searchParams.set('sign', sign);

    const headers = {
        'content-type': 'application/json',
    };
    if (accessToken) {
        headers['x-tts-access-token'] = accessToken;
    }

    const res = await fetch(url, {
        method,
        headers,
        body: bodyString || undefined,
    });

    const json = await res.json();
    if (!res.ok || (json.code && json.code !== 0)) {
        throw new Error(`TikTok Shop API error (${res.status}): ${JSON.stringify(json)}`);
    }
    return json;
}

module.exports = { signedRequest };
