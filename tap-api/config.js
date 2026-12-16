const path = require('path');

// Node 20.12+/22 supports reading a dotenv-style file natively.
try {
    process.loadEnvFile(path.join(__dirname, '.env'));
} catch (e) {
    // .env not present yet (e.g. before first-time setup) — fall through to
    // whatever is already in the environment.
}

const REGION_AUTH_DOMAIN = {
    us: 'https://partner.us.tiktokshop.com/open/authorize',
    row: 'https://partner.tiktokshop.com/open/authorize',
};

function required(name) {
    const value = process.env[name];
    if (!value) {
        throw new Error(`Missing required env var ${name}. Copy tap-api/.env.example to tap-api/.env and fill it in.`);
    }
    return value;
}

function getConfig() {
    const region = (process.env.TAP_REGION || 'us').toLowerCase();
    if (!REGION_AUTH_DOMAIN[region]) {
        throw new Error(`TAP_REGION must be "us" or "row", got "${region}"`);
    }
    return {
        region,
        appKey: required('TAP_APP_KEY'),
        appSecret: required('TAP_APP_SECRET'),
        serviceId: required('TAP_SERVICE_ID'),
        authDomain: REGION_AUTH_DOMAIN[region],
        tokenApiBase: 'https://auth.tiktok-shops.com/api/v2',
        shopApiBase: process.env.TAP_SHOP_API_BASE || 'https://open-api.tiktokglobalshop.com',
    };
}

module.exports = { getConfig };
