import verovio from 'verovio';
await new Promise((res) => { verovio.module.onRuntimeInitialized = res; });
const tk = new verovio.toolkit();
const opts = tk.getAvailableOptions();
const flat = {};
for (const group of Object.values(opts.groups || opts || {})) {
  if (group && group.options) Object.assign(flat, group.options);
}
const want = /justif|Width|spacing|argin|scale|^unit$|breaks|condense|adjust|systemMax|staff/i;
const hits = Object.entries(flat).filter(([k]) => want.test(k));
for (const [k, v] of hits) {
  console.log(`${k.padEnd(28)} default=${JSON.stringify(v.default)}`.padEnd(52) + String(v.description || '').slice(0, 72));
}
console.log('--- total options:', Object.keys(flat).length);
