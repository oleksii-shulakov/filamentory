// Move mode by photos: Purple Galaxy and Silver Silk+ on "Shelf A", Jade White already in "Box 1".
// Photos: Purple, Silver, Silver again, Jade White, Misty Blue (not in catalogue), one unreadable.
// Expect: 2 moves, 1 missing, 1 unread; nothing new added.
const { chromium } = require('playwright');
const dir = __dirname + '/';
(async () => {
  const b = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
  const p = await (await b.newContext({ viewport: { width: 393, height: 852 }, deviceScaleFactor: 2, permissions: ['camera'], locale: 'uk-UA' })).newPage();
  p.on('pageerror', (e) => console.log('PAGEERR', e.message));
  await p.goto('http://localhost:4173/');
  const spool = (id, code, name, line, hex, loc) => ({ id, brand: 'Bambu Lab', material: line, colorName: name, colorCode: code, hex, netWeight: 1000, remaining: 1000, spoolWeight: 250, location: loc, status: 'sealed', refill: false, driedAt: '', notes: '', tagUid: '', barcode: '', createdAt: 1, updatedAt: 1, deleted: 0, dirty: 0 });
  await p.evaluate(async (rows) => {
    await new Promise((res) => { const r = indexedDB.open('filament-catalog'); r.onsuccess = () => { const tx = r.result.transaction('spools', 'readwrite'); rows.forEach((x) => tx.objectStore('spools').put(x)); tx.oncomplete = () => { r.result.close(); res() } } })
  }, [spool('p1', '13602', 'Purple', 'PLA Galaxy', '#594177', 'Полиця A'), spool('s1', '13109', 'Silver', 'PLA Silk+', '#C8C8C8', 'Полиця A'), spool('j1', '10100', 'Jade White', 'PLA Basic', '#FFFFFF', 'Коробка 1')]);
  await p.reload();
  await p.click('.actions >> text=Скан');
  await p.click('.scan-mode >> text=Перемістити');
  await p.selectOption('.scan-actions select', 'Коробка 1');
  await p.setInputFiles('.scanner input[type=file]', ['2-image.jpg', '3-image.jpg', '8-image.jpg', '7-image.jpg', '4-image.jpg', '1-image.jpg'].map((f) => dir + f));
  await p.waitForSelector('.scanner .busy');
  await p.waitForTimeout(4000);
  await p.screenshot({ path: '/home/claude/work/move-photos-reading.png' });
  await p.waitForSelector('.scanner .busy', { state: 'detached', timeout: 300000 });
  await p.waitForTimeout(500);
  console.log(await p.$$eval('.scan-list li', (li) => li.map((x) => x.innerText.replace(/\s+/g, ' ').trim()).join('\n')));
  console.log('sum:', await p.textContent('.scan-sum'), '| cam-off:', await p.$$eval('.scanner.cam-off', (x) => x.length));
  console.log('button:', await p.textContent('.scan-actions .primary'));
  await p.screenshot({ path: '/home/claude/work/move-photos.png' });
  await p.click('.scan-actions .primary');
  await p.waitForTimeout(800);
  const rows = await p.evaluate(() => new Promise((res) => { const r = indexedDB.open('filament-catalog'); r.onsuccess = () => { const q = r.result.transaction('spools').objectStore('spools').getAll(); q.onsuccess = () => res(q.result.map((s) => `${s.colorName} ${s.material}: ${s.location}`)) } }));
  console.log('--- saved\n' + rows.sort().join('\n'));
  await b.close();
})();
