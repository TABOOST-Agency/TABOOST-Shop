const { getConfig } = require('./config');
const { buildAuthorizationLink, getTokenFromAuthCode, refreshAccessToken, getCategoryAssets } = require('./auth');
const { loadTokens, saveTokens, STORE_PATH } = require('./token-store');

function stampAndSave(tokenData) {
    saveTokens({ ...tokenData, obtained_at: Math.floor(Date.now() / 1000) });
    console.log(`Saved tokens to ${STORE_PATH}`);
}

async function cmdLink() {
    getConfig(); // throws early with a clear message if .env isn't filled in
    console.log('Open this link, log in as the partner, and choose');
    console.log('"Seller and Scalable Creator Match-Up (TAP)" on the authorization page:\n');
    console.log(buildAuthorizationLink());
    console.log('\nAfter approving, TikTok Shop redirects to the app\'s configured redirect URL');
    console.log('with an auth code in the "code" query param. Run:');
    console.log('  node tap-api/authorize.js exchange <auth_code>');
}

async function cmdExchange(authCode) {
    if (!authCode) {
        console.error('Usage: node tap-api/authorize.js exchange <auth_code>');
        process.exit(1);
    }
    const tokenData = await getTokenFromAuthCode(authCode);
    stampAndSave(tokenData);

    const categoryAssets = await getCategoryAssets(tokenData.access_token);
    console.log('\nAuthorized category assets (the cipher is required on every TAP API call):');
    console.log(JSON.stringify(categoryAssets, null, 2));

    const tokens = loadTokens();
    tokens.category_assets = categoryAssets;
    saveTokens(tokens);
}

async function cmdRefresh() {
    const tokens = loadTokens();
    if (!tokens) {
        console.error(`No stored tokens at ${STORE_PATH}. Run the "link"/"exchange" steps first.`);
        process.exit(1);
    }
    const tokenData = await refreshAccessToken(tokens.refresh_token);
    stampAndSave({ ...tokenData, category_assets: tokens.category_assets });
}

async function main() {
    const [, , cmd, arg] = process.argv;
    if (cmd === 'link') return cmdLink();
    if (cmd === 'exchange') return cmdExchange(arg);
    if (cmd === 'refresh') return cmdRefresh();

    console.log('Usage:');
    console.log('  node tap-api/authorize.js link            Print the authorization link to open');
    console.log('  node tap-api/authorize.js exchange <code>  Exchange an auth code for tokens');
    console.log('  node tap-api/authorize.js refresh          Refresh the stored access token');
    process.exit(1);
}

main().catch(err => {
    console.error(err.message);
    process.exit(1);
});
