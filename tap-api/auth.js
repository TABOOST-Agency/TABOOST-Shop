const { getConfig } = require('./config');
const { signedRequest } = require('./client');

// https://partner.tiktokshop.com/docv2/page/partner-authorization-guide
function buildAuthorizationLink() {
    const config = getConfig();
    return `${config.authDomain}?service_id=${config.serviceId}`;
}

// Token endpoints are not signed — app_secret is sent directly as a query
// param here, unlike the signed Affiliate Partner API calls in client.js.
async function requestToken(params) {
    const config = getConfig();
    const url = new URL(`${config.tokenApiBase}/token/get`);
    for (const [key, value] of Object.entries(params)) {
        url.searchParams.set(key, value);
    }
    const res = await fetch(url);
    const json = await res.json();
    if (!res.ok || (json.code && json.code !== 0)) {
        throw new Error(`Token request failed (${res.status}): ${JSON.stringify(json)}`);
    }
    return json.data;
}

function getTokenFromAuthCode(authCode) {
    const config = getConfig();
    return requestToken({
        app_key: config.appKey,
        app_secret: config.appSecret,
        auth_code: authCode,
        grant_type: 'authorized_code',
    });
}

async function refreshAccessToken(refreshToken) {
    const config = getConfig();
    const url = new URL(`${config.tokenApiBase}/token/refresh`);
    url.searchParams.set('app_key', config.appKey);
    url.searchParams.set('app_secret', config.appSecret);
    url.searchParams.set('refresh_token', refreshToken);
    url.searchParams.set('grant_type', 'refresh_token');
    const res = await fetch(url);
    const json = await res.json();
    if (!res.ok || (json.code && json.code !== 0)) {
        throw new Error(`Token refresh failed (${res.status}): ${JSON.stringify(json)}`);
    }
    return json.data;
}

// https://partner.tiktokshop.com/docv2/page/partner-authorization-guide
// Must be called before any partner-category (TAP) API call — the returned
// cipher identifies which authorized category asset to act on.
async function getCategoryAssets(accessToken) {
    const json = await signedRequest({
        method: 'GET',
        path: '/authorization/202405/category_assets',
        accessToken,
    });
    return json.data.category_assets;
}

module.exports = {
    buildAuthorizationLink,
    getTokenFromAuthCode,
    refreshAccessToken,
    getCategoryAssets,
};
