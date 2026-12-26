// Store screenshots from the running app (vite preview on :4173) with realistic sample data.
// node scripts/store-screenshots.cjs <outDir> <fakeCamera.mjpeg>
const { chromium } = require('playwright')
const path = require('path')
const catalog = require('../src/data/bambu-catalog.json').colors
const OUT = process.argv[2] || 'store/screenshots-new'
const CAM = process.argv[3]
const URL = 'http://localhost:4173/'

const DEVICES = {
  'iphone-6.3': { width: 402, height: 874, scale: 3 }, // 1206×2622
  'iphone-6.9': { width: 440, height: 956, scale: 3 }, // 1320×2868
  'ipad-13': { width: 1032, height: 1376, scale: 2 }, // 2064×2752
  'android-phone': { width: 360, height: 800, scale: 3 }, // 1080×2400
}
const SAMPLE = [
  ['10100', 'AMS Lite 1', 0.62, 'open'], ['10101', 'AMS Lite 2', 0.35, 'open'], ['13602', 'AMS Lite 3', 0.81, 'open'],
  ['13405', 'AMS Lite 4', 0.12, 'open'], ['30108', 'dry', 1, 'sealed'], ['13109', 'dry', 1, 'sealed'],
  ['13101', 'dry', 0.55, 'open'], ['10601', 'shelf', 1, 'sealed'], ['10501', 'shelf', 0.08, 'open'],
  ['11101', 'shelf', 1, 'sealed'], ['12104', 'shelf', 0.7, 'open'], ['10801', 'shelf', 1, 'sealed'],
  ['31100', 'dry', 0.9, 'open'], ['10201', 'shelf', 1, 'sealed'],
]
const PLACES = { uk: { dry: 'Сухобокс', shelf: 'Полиця' }, en: { dry: 'Dry box', shelf: 'Shelf' } }

function spools(lang) {
  const now = Date.now()
  return SAMPLE.map(([code, place, pct, status], i) => {
    const c = catalog.find((x) => x.code === code)
    const loc = PLACES[lang][place] ?? place
    return {
      id: 'demo' + i, brand: 'Bambu Lab', material: c.line, colorName: c.name, colorCode: c.code, hex: c.hex,
      netWeight: 1000, remaining: Math.round(1000 * pct), spoolWeight: 250, location: loc, status, refill: false,
      driedAt: '', notes: '', tagUid: '', barcode: '', createdAt: now - i * 864e5, updatedAt: now - i * 864e5, deleted: 0, dirty: 0,
    }
  })
}

async function seed(page, lang) {
  await page.evaluate(async ({ lang, rows }) => {
    localStorage.setItem('lang', lang)
    await new Promise((res, rej) => {
      const r = indexedDB.open('filament-catalog')
      r.onerror = () => rej(r.error)
      r.onsuccess = () => {
        const tx = r.result.transaction('spools', 'readwrite')
        const st = tx.objectStore('spools')
        st.clear()
        for (const s of rows) st.put(s)
        tx.oncomplete = () => { r.result.close(); res() }
      }
    })
  }, { lang, rows: spools(lang) })
  await page.reload()
  await page.waitForSelector('.card')
  await page.waitForTimeout(400)
}

;(async () => {
  const b = await chromium.launch({
    args: CAM ? ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${CAM}`] : [],
  })
  for (const lang of ['en', 'uk']) {
    for (const [dev, v] of Object.entries(DEVICES)) {
      for (const scheme of ['light', 'dark']) {
        const ctx = await b.newContext({ viewport: { width: v.width, height: v.height }, deviceScaleFactor: v.scale, colorScheme: scheme, permissions: ['camera'], locale: lang === 'uk' ? 'uk-UA' : 'en-GB' })
        const p = await ctx.newPage()
        await p.goto(URL)
        await p.waitForTimeout(800)
        await seed(p, lang)
        const shot = (n) => p.screenshot({ path: path.join(OUT, `${lang}-${dev}-${n}${scheme === 'dark' ? '-dark' : ''}.png`) })
        if (scheme === 'dark') { await shot('1-catalog'); await ctx.close(); continue }
        await shot('1-catalog')
        // 2: live scanner with a recognised box
        if (CAM) {
          await p.click('.actions .primary')
          await p.waitForFunction(() => document.querySelectorAll('.scan-list li').length >= 2, null, { timeout: 30000 }).catch(() => {})
          await p.waitForSelector('.scan-flash', { timeout: 15000 }).catch(() => {})
          await shot('2-scanner')
          await p.click('.scan-top button[aria-label]')
          await p.waitForTimeout(400)
        }
        // 3: spool editor
        await p.locator('.card').nth(2).click()
        await p.waitForSelector('#ed-color')
        await p.waitForTimeout(400)
        await shot('3-spool')
        // 4: filament picker
        await p.click('.picker-cur').catch(() => {})
        await p.waitForTimeout(500)
        await shot('4-picker')
        await p.keyboard.press('Escape')
        await p.reload(); await p.waitForSelector('.card')
        // 5: select several
        const sel = lang === 'uk' ? 'Вибрати' : 'Select'
        await p.click(`text=${sel}`)
        for (const i of [1, 4, 6]) await p.locator('.card').nth(i).click()
        await p.waitForTimeout(300)
        await shot('5-select')
        await ctx.close()
        console.log('done', lang, dev)
      }
    }
  }
  await b.close()
})()
