import verovio from 'verovio';
await new Promise((res) => { verovio.module.onRuntimeInitialized = res; });
const tk = new verovio.toolkit();
const names = [];
let o = tk;
while (o && o !== Object.prototype) {
  for (const k of Object.getOwnPropertyNames(o)) if (typeof tk[k] === 'function') names.push(k);
  o = Object.getPrototypeOf(o);
}
console.log([...new Set(names)].sort().join('\n'));
