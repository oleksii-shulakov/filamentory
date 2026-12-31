// Move mode: two Purple Galaxy and one Silver Silk+ are on "Shelf A"; scan the boxes with "Box 1" chosen.
// Expect: catalogue spools change place, boxes not in the catalogue are listed as missing.
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--use-file-for-fake-video-capture=/home/claude/work/vid/cam.mjpeg'] });
  const p = await (await b.newContext({ viewport: { width: 393, height: 852 }, deviceScaleFactor: 2, permissions: ['camera'], locale: 'uk-UA' })).newPage();
  p.on('pageerror', (e) => console.log('PAGEERR', e.message));
  await p.goto('http://localhost:4173/');
  const spool = (id, code, name, line, hex, loc) => ({ id, brand: 'Bambu Lab', material: line, colorName: name, colorCode: code, hex, netWeight: 1000, remaining: 1000, spoolWeight: 250, location: loc, status: 'sealed', refill: false, driedAt: '', notes: '', tagUid: '', barcode: '', createdAt: 1, updatedAt: 1, deleted: 0, dirty: 0 });
  await p.evaluate(async (rows) => {
    await new Promise((res) => { const r = indexedDB.open('filament-catalog'); r.onsuccess = () => { const tx = r.result.transaction('spools', 'readwrite'); rows.forEach((x) => tx.objectStore('spools').put(x)); tx.oncomplete = () => { r.result.close(); res() } } })
  }, [spool('p1', '13602', 'Purple', 'PLA Galaxy', '#594177', 'Полиця A'), spool('p2', '13602', 'Purple', 'PLA Galaxy', '#594177', 'Полиця A'), spool('s1', '13109', 'Silver', 'PLA Silk+', '#C8C8C8', 'Полиця A'), spool('j1', '10100', 'Jade White', 'PLA Basic', '#FFFFFF', 'Коробка 1')]);
  await p.reload();
  await p.click('.actions >> text=Скан');
  await p.click('.scan-mode >> text=Перемістити');
  await p.selectOption('.scan-actions select', 'Коробка 1');
  await p.waitForTimeout(26000);
  await p.screenshot({ path: '/home/claude/work/move.png' });
  console.log(await p.$$eval('.scan-list li', (li) => li.map((x) => x.innerText.replace(/\s+/g, ' ').trim())).then((x) => x.join('\n')));
  console.log('button:', await p.textContent('.scan-actions .primary'));
  await p.click('.scan-actions .primary');
  await p.waitForTimeout(800);
  const rows = await p.evaluate(() => new Promise((res) => { const r = indexedDB.open('filament-catalog'); r.onsuccess = () => { const q = r.result.transaction('spools').objectStore('spools').getAll(); q.onsuccess = () => res(q.result.map((s) => `${s.colorName} ${s.material}: ${s.location}`)) } }));
  console.log('--- saved\n' + rows.sort().join('\n'));
  await b.close();
})();
