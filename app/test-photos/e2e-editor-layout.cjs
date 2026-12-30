// Spool editor layout on a phone width: nothing in the colour or "dried" rows may overflow into its neighbour.
const { chromium, webkit } = require('playwright');
(async () => {
  for (const [name, bt] of [['chromium', chromium], ['webkit', webkit]]) {
    let b
    try { b = await bt.launch() } catch { console.log(name, 'not installed'); continue }
    const p = await (await b.newContext({ viewport: { width: 393, height: 852 }, deviceScaleFactor: 2, locale: 'uk-UA' })).newPage()
    await p.goto('http://localhost:4173/')
    await p.click('.actions >> text=Вручну')
    await p.waitForSelector('#ed-dried')
    const r = await p.evaluate(() => {
      const box = (el) => { const r = el.getBoundingClientRect(); return { l: Math.round(r.left), r: Math.round(r.right), t: Math.round(r.top), b: Math.round(r.bottom) } }
      const over = (a, c) => a.l < c.r && c.l < a.r && a.t < c.b && c.t < a.b
      const out = []
      // every pair of siblings in the editor's form rows
      for (const row of document.querySelectorAll('.sheet .grid2, .sheet .row, .sheet .daterow, .sheet .colorrow, .sheet .field')) {
        const kids = [...row.children].filter((k) => k.getBoundingClientRect().width > 0)
        for (let i = 0; i < kids.length; i++)
          for (let j = i + 1; j < kids.length; j++)
            if (over(box(kids[i]), box(kids[j]))) out.push(`${row.className}: <${kids[i].tagName.toLowerCase()} ${kids[i].className || kids[i].id}> overlaps <${kids[j].tagName.toLowerCase()} ${kids[j].className || kids[j].id}>`)
      }
      // anything wider than its sheet
      const sheet = box(document.querySelector('.sheet'))
      for (const el of document.querySelectorAll('.sheet input, .sheet button, .sheet select'))
        if (el.getBoundingClientRect().width && box(el).r > sheet.r + 1) out.push(`overflows sheet: ${el.tagName.toLowerCase()} ${el.id || el.className}`)
      return out
    })
    console.log(name, r.length ? '\n  ' + r.join('\n  ') : 'no overlaps')
    await p.screenshot({ path: `/home/claude/work/ed-${name}-top.png` })
    await p.locator('#ed-dried').scrollIntoViewIfNeeded()
    await p.screenshot({ path: `/home/claude/work/ed-${name}.png` })
    await b.close()
  }
})()
