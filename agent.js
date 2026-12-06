// یہ پروگرام دکان کے کمپیوٹر پر چلتا ہے (جس سے پرنٹر جڑا ہو)
const fs = require('fs'), os = require('os'), path = require('path'), { execFile } = require('child_process');
const { SERVER_URL, AGENT_KEY, PRINTER_NAME } = process.env;
const H = { 'x-agent-key': AGENT_KEY };

async function print(file, o) {
  if (process.platform === 'win32') {
    const p = require('pdf-to-printer');
    for (let i = 0; i < o.copies; i++)
      await p.print(file, { printer: PRINTER_NAME || undefined, monochrome: o.color === 'bw' });
  } else {
    const args = ['-n', String(o.copies)];
    if (PRINTER_NAME) args.push('-d', PRINTER_NAME);
    if (o.color === 'bw') args.push('-o', 'print-color-mode=monochrome');
    await new Promise((ok, no) => execFile('lp', [...args, file], (e) => (e ? no(e) : ok())));
  }
}

let busy = false;
setInterval(async () => {
  if (busy) return;
  busy = true;
  try {
    const o = await (await fetch(`${SERVER_URL}/api/agent/next`, { headers: H })).json();
    if (o) {
      const buf = Buffer.from(await (await fetch(`${SERVER_URL}/api/agent/file/${o.id}`, { headers: H })).arrayBuffer());
      const f = path.join(os.tmpdir(), o.id + '.pdf');
      fs.writeFileSync(f, buf);
      await print(f, o);
      fs.unlinkSync(f);
      await fetch(`${SERVER_URL}/api/agent/done/${o.id}`, { method: 'POST', headers: H });
      console.log('پرنٹ ہو گیا:', o.id);
    }
  } catch (e) {
    console.error('خرابی:', e.message);
  }
  busy = false;
}, 5000);

console.log('پرنٹ ایجنٹ چل رہا ہے، نئے آرڈر کا انتظار ہے…');
