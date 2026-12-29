import { createRequire } from 'node:module'; const { chromium } = createRequire('/opt/node22/lib/node_modules/')('playwright');
const b = await chromium.launch(), p = await b.newPage();
const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="100%" height="100%" style="display:block"><rect width="512" height="512" fill="#0b6b4f"/><path d="M128 250 256 142l128 108v122a18 18 0 0 1-18 18H146a18 18 0 0 1-18-18z" fill="#f4f6f3"/><path d="M186 336v-30M256 336v-72M326 336v-50" stroke="#0b6b4f" stroke-width="34" stroke-linecap="round"/></svg>`;
for (const t of [180, 192, 512]) { await p.setViewportSize({ width: t, height: t }); await p.setContent(`<body style="margin:0">${svg}`); await p.screenshot({ path: `public/icones/icone-${t}.png` }); }
await b.close();
