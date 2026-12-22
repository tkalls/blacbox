// Asks the caretaker on the TV how it is doing, through Family Home's own page (no other app may call it).
// node --no-warnings bin/caretaker.mjs [method] ['{"json":"body"}']
import { inspector, HOME } from '../lab/run/lib.mjs';
const [method = 'health', body = '{}'] = process.argv.slice(2);
const kill = setTimeout(() => { console.log('no answer in 25 s'); process.exit(1); }, 25000);
const i = await inspector(HOME);
console.log(JSON.stringify(await i.eval(`new Promise((d) => { const b = window.__ct = new PalmServiceBridge(); b.onservicecallback = (r) => d(JSON.parse(r)); b.call('luna://com.blacbox.familyhome.service/${method}', ${JSON.stringify(body)}); setTimeout(() => d('the caretaker did not answer in 12 s'), 12000); })`), null, 1));
clearTimeout(kill); i.close(); process.exit(0);
