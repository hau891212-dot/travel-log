// 照片辨識：把旅伴上傳的照片交給 Claude 看。kind=info（資訊分頁）、dg-item（代購商品）、dg-tag（價格牌）。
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

// 代購：商品照 / 網頁或聊天截圖 → 一或多樣要買的東西
const DG_ITEM_PROMPT = `這些照片是旅伴要幫朋友代購的東西，可能是商品照、網頁截圖，或朋友在聊天裡列的購物清單。請找出要買的商品，只回傳一個 JSON 物件，不要加任何其他文字：
{"items":[{"name":"","cat":"","store":"","region":"","for":"","qty":1,"note":""}]}
- 一樣商品一筆，最多 10 筆；看不出任何商品就回傳 {"items":[]}。
- name：品牌＋品名，含容量、色號或口味；原文是韓文或日文就保留原文，後面用括號附繁體中文，例如「innisfree 綠茶精華 80ml」「キャベジン（克潮靈胃腸藥）」。看不出品名就用 20 字內描述。不要編造。
- cat：只能是 beauty（美妝保養）、drug（藥品保健）、food（零食食品）、fashion（服飾配件）、tech（3C 家電）、home（生活雜貨）、other（其他）其中一個。
- store：照片裡看得出在哪裡買（例如 Olive Young、唐吉訶德、樂天免稅店、官網名稱）才填，否則 ""。
- region：韓國商品或在韓國買填 "kr"，日本填 "jp"，看不出填 ""。
- for：聊天截圖裡看得出是誰要的才填那個人的名字，否則 ""。
- qty：數量，看不出就填 1。
- note：顏色、尺寸、預算等要注意的，繁體中文，最多 60 字，沒有就填 ""。`;

// 代購：價格牌 / 收據 → 價格
const DG_TAG_PROMPT = `這是在韓國或日本商店拍的價格牌、貨架標籤或收據。請讀出價格，只回傳一個 JSON 物件，不要加任何其他文字：
{"name":"","price":0,"cur":"","note":""}
- price：一件的價格（數字，不要逗號）。有含稅價就用含稅價；有折扣後的價格就用折扣後的；收據有多樣商品時用最主要那一樣。看不出填 0。
- cur：KRW、JPY 或 TWD；看貨幣符號或文字（원、₩ 是 KRW，円、¥ 是 JPY），看不出填 ""。
- name：標籤上的商品名，韓文日文保留原文，後面括號附繁體中文；看不出填 ""。
- note：稅前稅後、折扣條件、買幾送幾等，繁體中文，最多 40 字，沒有填 ""。`;
const DG_CATS = ['beauty', 'drug', 'food', 'fashion', 'tech', 'home', 'other'];
const str = (v, n) => String(v ?? '').trim().slice(0, n);

function parseJson(text) {
  const m = /\{[\s\S]*\}/.exec(text || '');
  if (!m) return null;
  try { return JSON.parse(m[0]); } catch { return null; }
}
function parseDgItems(text) {
  const o = parseJson(text);
  if (!o || !Array.isArray(o.items)) return null;
  return {
    items: o.items.slice(0, 10).map(x => ({
      name: str(x?.name, 80),
      cat: DG_CATS.includes(x?.cat) ? x.cat : '',
      store: str(x?.store, 40),
      region: ['kr', 'jp'].includes(x?.region) ? x.region : '',
      for: str(x?.for, 20),
      qty: Math.min(99, Math.max(1, Math.round(+x?.qty || 1))),
      note: str(x?.note, 120),
    })).filter(x => x.name),
  };
}
function parseDgTag(text) {
  const o = parseJson(text);
  if (!o) return null;
  const price = Math.max(0, +String(o.price ?? 0).replace(/[^\d.]/g, '') || 0);
  return { name: str(o.name, 80), price, cur: ['KRW', 'JPY', 'TWD'].includes(o.cur) ? o.cur : '', note: str(o.note, 80) };
}
const KINDS = {
  info: { prompt: PROMPT, parse: t => parseResult(t) },
  'dg-item': { prompt: DG_ITEM_PROMPT, parse: parseDgItems },
  'dg-tag': { prompt: DG_TAG_PROMPT, parse: parseDgTag },
};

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
    const { code, images, kind = 'info' } = req.body || {};
    const K = KINDS[kind];
    if (!K) return res.status(400).json({ error: 'bad kind' });
    if (typeof code !== 'string' || code.length < 20 || code.length > 64 || !/^[a-z0-9]+$/.test(code)
      || !Array.isArray(images) || !images.length || images.length > MAX_IMAGES) return res.status(400).json({ error: 'bad request' });

    const content = [];
    for (const d of images) {
      const m = typeof d === 'string' && /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(d);
      if (!m || m[2].length > MAX_B64) return res.status(400).json({ error: 'bad image' });
      content.push({ type: 'image', source: { type: 'base64', media_type: m[1], data: m[2] } });
    }
    content.push({ type: 'text', text: K.prompt });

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
      const out = K.parse((data.content || []).map(b => b.text || '').join(''));
      return out ? res.json(out) : res.status(502).json({ error: 'unparsable' });
    } catch (e) {
      console.error(e);
      return res.status(500).json({ error: 'failed' });
    }
  }
);

exports._parseResult = parseResult;
exports._parseDgItems = parseDgItems;
exports._parseDgTag = parseDgTag;
