// 照片辨識：把旅伴上傳的照片交給 Claude 看，回傳名稱 / 城市 / 分類 / 重點整理。
// 金鑰只放在雲端 secret（ANTHROPIC_API_KEY），不會出現在網頁裡。
const { onRequest } = require('firebase-functions/v2/https');
const { defineSecret } = require('firebase-functions/params');
const admin = require('firebase-admin');

admin.initializeApp();
const KEY = defineSecret('ANTHROPIC_API_KEY');
const MODEL = 'claude-haiku-5-5';
const DAILY_LIMIT = 150;          // 每個旅程每天最多辨識幾次（防止被濫用）
const MAX_IMAGES = 3;
const MAX_B64 = 4_000_000;        // 單張 base64 長度上限

const PROMPT = `這些照片是旅伴在釜山或福岡旅遊時分享的。請判斷內容，只回傳一個 JSON 物件，不要加任何其他文字：
{"title":"","city":"","cat":"","note":""}
- title：店名、景點名或物品名，看得出來才填（招牌、菜單、收據上有寫），否則用 20 字內的簡短描述，例如「烤五花肉定食」。不要編造店名。
- city：看得出是釜山填 "busan"，福岡填 "fukuoka"，不確定填 ""。
- cat：只能是 food、drug、shop、spot、move、stay、tip、other 其中一個（food 美食、drug 藥妝、shop 購物、spot 景點、move 交通、stay 住宿、tip 小撇步、other 其他）。
- note：用繁體中文整理重點，例如菜單與價格、營業時間、地址、注意事項；韓文、日文請翻成中文；最多 120 字；沒有資訊就填 ""。
不確定的欄位一律留空字串。`;

const CATS = ['food', 'drug', 'shop', 'spot', 'move', 'stay', 'tip', 'other'];

function parseResult(text) {
  const m = /\{[\s\S]*\}/.exec(text || '');
  if (!m) return null;
  try {
    const o = JSON.parse(m[0]);
    return {
      title: String(o.title || '').slice(0, 60),
      city: ['busan', 'fukuoka'].includes(o.city) ? o.city : '',
      cat: CATS.includes(o.cat) ? o.cat : '',
      note: String(o.note || '').slice(0, 400),
    };
  } catch { return null; }
}

exports.recognize = onRequest(
  { region: 'asia-east1', secrets: [KEY], cors: true, maxInstances: 3, timeoutSeconds: 60, memory: '256MiB' },
  async (req, res) => {
    if (req.method !== 'POST') return res.status(405).json({ error: 'method' });
    const { code, images } = req.body || {};
    if (typeof code !== 'string' || code.length < 20 || code.length > 64 || !/^[a-z0-9]+$/.test(code)
      || !Array.isArray(images) || !images.length || images.length > MAX_IMAGES) return res.status(400).json({ error: 'bad request' });

    const content = [];
    for (const d of images) {
      const m = typeof d === 'string' && /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(d);
      if (!m || m[2].length > MAX_B64) return res.status(400).json({ error: 'bad image' });
      content.push({ type: 'image', source: { type: 'base64', media_type: m[1], data: m[2] } });
    }
    content.push({ type: 'text', text: PROMPT });

    const db = admin.firestore();
    // 只有真的存在的旅程（知道分享碼的人）才能用
    if (!(await db.doc(`trips/${code}`).get()).exists) return res.status(403).json({ error: 'unknown trip' });
    const ref = db.doc(`aiUsage/${code}_${new Date().toISOString().slice(0, 10)}`);
    const allowed = await db.runTransaction(async tx => {
      const n = (await tx.get(ref)).data()?.n || 0;
      if (n >= DAILY_LIMIT) return false;
      tx.set(ref, { n: n + 1, at: Date.now() });
      return true;
    });
    if (!allowed) return res.status(429).json({ error: 'limit' });

    try {
      const r = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: { 'x-api-key': KEY.value(), 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
        body: JSON.stringify({ model: MODEL, max_tokens: 2000, output_config: { effort: 'low' }, messages: [{ role: 'user', content }] }),
      });
      if (!r.ok) {
        const t = (await r.text()).slice(0, 300);
        console.error('anthropic', r.status, t);
        return res.status(/credit balance/i.test(t) ? 402 : 502).json({ error: /credit balance/i.test(t) ? 'credit' : 'upstream' });
      }
      const data = await r.json();
      const out = parseResult((data.content || []).map(b => b.text || '').join(''));
      return out ? res.json(out) : res.status(502).json({ error: 'unparsable' });
    } catch (e) {
      console.error(e);
      return res.status(500).json({ error: 'failed' });
    }
  }
);

exports._parseResult = parseResult;
