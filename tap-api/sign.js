const crypto = require('crypto');

// Implements TikTok Shop's documented signing algorithm:
// https://partner.tiktokshop.com/docv2/page/sign-your-api-request
// sign = HMAC_SHA256(secret + path + sortedParams + body + secret, key=secret)
function signRequest({ path, query = {}, body = '', secret }) {
    const keys = Object.keys(query)
        .filter(k => k !== 'sign' && k !== 'access_token')
        .sort();

    let input = '';
    for (const key of keys) {
        input += key + String(query[key]);
    }

    input = path + input;

    if (body) {
        input += body;
    }

    input = secret + input + secret;

    return crypto.createHmac('sha256', secret).update(input).digest('hex');
}

module.exports = { signRequest };
