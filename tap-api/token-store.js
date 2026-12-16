const fs = require('fs');
const path = require('path');

const STORE_PATH = path.join(__dirname, '.tokens.json');

function loadTokens() {
    if (!fs.existsSync(STORE_PATH)) return null;
    return JSON.parse(fs.readFileSync(STORE_PATH, 'utf8'));
}

function saveTokens(tokens) {
    fs.writeFileSync(STORE_PATH, JSON.stringify(tokens, null, 2));
}

module.exports = { loadTokens, saveTokens, STORE_PATH };
