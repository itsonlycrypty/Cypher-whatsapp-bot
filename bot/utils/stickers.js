const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const STICKERS_DIR = path.join(__dirname, '..', 'data', 'stickers');
const INDEX_FILE = path.join(STICKERS_DIR, 'index.json');
if (!fs.existsSync(STICKERS_DIR)) fs.mkdirSync(STICKERS_DIR, { recursive: true });

function loadIndex() {
    try {
        if (!fs.existsSync(INDEX_FILE)) {
            fs.writeFileSync(INDEX_FILE, JSON.stringify([], null, 2));
            return [];
        }
        const arr = JSON.parse(fs.readFileSync(INDEX_FILE, 'utf8'));
        return Array.isArray(arr) ? arr : [];
    } catch (e) { return []; }
}

function saveIndex(arr) {
    try { fs.writeFileSync(INDEX_FILE, JSON.stringify(arr, null, 2)); } catch (e) {}
}

function saveStickerBuffer(buf, name = '') {
    if (!buf || !Buffer.isBuffer(buf)) throw new Error('Invalid sticker buffer');
    const id = crypto.randomBytes(6).toString('hex');
    const cleanName = String(name || `sticker_${id}`).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 30);
    const fileName = `${cleanName}_${id}.webp`;
    const filePath = path.join(STICKERS_DIR, fileName);
    fs.writeFileSync(filePath, buf);
    const idx = loadIndex();
    idx.push({ id, name: cleanName, file: fileName, ts: Date.now() });
    saveIndex(idx);
    return { id, name: cleanName, file: fileName };
}

function listStickers() { return loadIndex(); }

function deleteSticker(query) {
    const idx = loadIndex();
    const q = String(query || '').toLowerCase();
    const target = idx.find(s => s.id === q || s.name.toLowerCase() === q || s.file.toLowerCase() === q);
    if (!target) return false;
    try { fs.rmSync(path.join(STICKERS_DIR, target.file), { force: true }); } catch (e) {}
    saveIndex(idx.filter(s => s.id !== target.id));
    return true;
}

function getStickerBuffer(query = '') {
    const idx = loadIndex();
    if (!idx.length) return null;
    let target;
    if (query) {
        const q = String(query).toLowerCase();
        target = idx.find(s => s.id === q || s.name.toLowerCase().includes(q));
    }
    if (!target) target = idx[Math.floor(Math.random() * idx.length)];
    if (!target) return null;
    const p = path.join(STICKERS_DIR, target.file);
    if (!fs.existsSync(p)) return null;
    try { return { buffer: fs.readFileSync(p), meta: target }; } catch (e) { return null; }
}

function getRandomSticker() { return getStickerBuffer(''); }

module.exports = { saveStickerBuffer, listStickers, deleteSticker, getStickerBuffer, getRandomSticker, STICKERS_DIR };
