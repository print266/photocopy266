const express = require('express'), multer = require('multer'), fs = require('fs'), crypto = require('crypto');
const { PDFDocument } = require('pdf-lib');
const Razorpay = require('razorpay');

const { RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET, AGENT_KEY, PORT = 3000 } = process.env;
const PRICE = { bw: 2, color: 10 }; // روپے فی صفحہ — یہاں قیمت بدلیں
const rzp = new Razorpay({ key_id: RAZORPAY_KEY_ID, key_secret: RAZORPAY_KEY_SECRET });

fs.mkdirSync('uploads', { recursive: true });
const DB = 'orders.json';
const load = () => (fs.existsSync(DB) ? JSON.parse(fs.readFileSync(DB)) : {});
const save = (o) => fs.writeFileSync(DB, JSON.stringify(o, null, 1));
const upload = multer({ dest: 'uploads', limits: { fileSize: 25e6 } });

const app = express();
app.use(express.json());
app.use(express.static('public'));

app.get('/api/prices', (_, res) => res.json(PRICE));

// 1) گاہک فائل بھیجتا ہے → آرڈر اور ادائیگی کا آرڈر بنتا ہے
app.post('/api/order', upload.single('file'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'فائل نہیں ملی' });
    const pages = (await PDFDocument.load(fs.readFileSync(req.file.path))).getPageCount();
    const copies = Math.min(Math.max(parseInt(req.body.copies) || 1, 1), 100);
    const color = req.body.color === 'color' ? 'color' : 'bw';
    const amount = pages * copies * PRICE[color];
    const id = crypto.randomUUID();
    const rz = await rzp.orders.create({ amount: amount * 100, currency: 'INR', receipt: id.slice(0, 30) });
    const orders = load();
    orders[id] = { id, file: req.file.path, pages, copies, color, amount, rzId: rz.id, status: 'pending', at: Date.now() };
    save(orders);
    res.json({ id, pages, amount, rzOrderId: rz.id, key: RAZORPAY_KEY_ID });
  } catch (e) {
    if (req.file) fs.unlink(req.file.path, () => {});
    res.status(400).json({ error: 'صرف درست PDF فائل قبول ہے (پاس ورڈ والی نہیں)' });
  }
});

// 2) ادائیگی کی تصدیق (دستخط چیک ہوتا ہے، جعلی ادائیگی نہیں چلے گی)
app.post('/api/verify', (req, res) => {
  const { id, razorpay_payment_id, razorpay_signature } = req.body;
  const orders = load(), o = orders[id];
  if (!o) return res.status(404).end();
  const expected = crypto.createHmac('sha256', RAZORPAY_KEY_SECRET).update(o.rzId + '|' + razorpay_payment_id).digest('hex');
  if (expected !== razorpay_signature) return res.status(400).end();
  o.status = 'paid';
  save(orders);
  res.json({ ok: true });
});

app.get('/api/status/:id', (req, res) => res.json({ status: (load()[req.params.id] || {}).status || 'unknown' }));

// 3) دکان کا پروگرام (agent.js) یہ استعمال کرتا ہے
const auth = (req, res, next) => (req.get('x-agent-key') === AGENT_KEY ? next() : res.status(401).end());

app.get('/api/agent/next', auth, (_, res) => {
  const o = Object.values(load()).find((x) => x.status === 'paid');
  res.json(o ? { id: o.id, copies: o.copies, color: o.color } : null);
});
app.get('/api/agent/file/:id', auth, (req, res) => {
  const o = load()[req.params.id];
  o ? res.download(o.file) : res.status(404).end();
});
app.post('/api/agent/done/:id', auth, (req, res) => {
  const orders = load(), o = orders[req.params.id];
  if (o) { o.status = 'printed'; fs.unlink(o.file, () => {}); save(orders); } // پرنٹ کے بعد فائل مٹا دی جاتی ہے
  res.json({ ok: true });
});

app.listen(PORT, () => console.log('سرور چل رہا ہے: پورٹ', PORT));
