import { useEffect, useRef, useState } from 'react'
import { Sheet } from './Sheet'
import { exportJson, getMeta, importJson, setMeta } from '../data/db'
import { getSyncSettings, lastSyncAt, saveSyncSettings, syncNow } from '../data/sync'
import { catalog, storeCatalog } from '../data/catalog'
import { importFromGitHub } from '../data/bambuImport'
import { LANGS, locale, setLang, t, tn, useLang } from '../i18n'
import { clearSamples, collecting, sampleCount, sampleFiles, setCollecting } from '../features/samples'

const colorsN = (n: number) => tn(n, ['колір', 'кольори', 'кольорів'], ['colour', 'colours'])
const materialsN = (n: number) => tn(n, ['матеріал', 'матеріали', 'матеріалів'], ['material', 'materials'])

export function Settings({ onClose, notify }: { onClose: () => void; notify: (m: string) => void }) {
  const [serverUrl, setServerUrl] = useState('')
  const [token, setToken] = useState('')
  const [base, setBase] = useState('')
  const [last, setLast] = useState(0)
  const [busy, setBusy] = useState(false)
  const [ready, setReady] = useState(false)
  const [cat, setCat] = useState(catalog())
  const [catBusy, setCatBusy] = useState(false)
  const file = useRef<HTMLInputElement>(null)
  const [collect, setCollect] = useState(false)
  const [samples, setSamples] = useState(0)
  const lang = useLang()

  useEffect(() => {
    Promise.all([collecting(), sampleCount()]).then(([on, n]) => {
      setCollect(on)
      setSamples(n)
    })
    Promise.all([getSyncSettings(), getMeta('linkBase', ''), lastSyncAt()]).then(([s, b, l]) => {
      setServerUrl(s.serverUrl)
      setToken(s.token)
      setBase(b)
      setLast(l)
      setReady(true)
    })
  }, [])

  async function shareSamples() {
    const files = await sampleFiles()
    const data = { files, title: 'Filamentory labels', text: t('Етикетки для покращення розпізнавання Filamentory. Надішли на oleksii@shulakov.org.ua') }
    try {
      if (navigator.canShare?.(data)) await navigator.share(data)
      else {
        // No share sheet with files here (desktop browser): download them one by one.
        for (const f of files) {
          const a = document.createElement('a')
          a.href = URL.createObjectURL(f)
          a.download = f.name
          a.click()
          setTimeout(() => URL.revokeObjectURL(a.href), 2000)
        }
      }
    } catch (e) {
      if ((e as Error).name !== 'AbortError') notify((e as Error).message)
    }
  }

  async function persist() {
    await saveSyncSettings({ serverUrl, token })
    await setMeta('linkBase', base.trim())
  }

  async function sync() {
    setBusy(true)
    try {
      await persist()
      const r = await syncNow()
      setLast(r.at)
      notify(t('Синхронізовано: надіслано {s}, отримано {r}', { s: r.sent, r: r.received }))
    } catch (e) {
      notify((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function updateCatalog() {
    setCatBusy(true)
    try {
      const c = await importFromGitHub()
      await storeCatalog(c)
      setCat(c)
      notify(t('Каталог оновлено: {c}, {m}', { c: colorsN(c.colors.length), m: materialsN(c.materials.length) }))
    } catch (e) {
      notify(t('Не вдалося оновити каталог: ') + (e as Error).message)
    } finally {
      setCatBusy(false)
    }
  }

  async function doExport() {
    const json = await exportJson()
    const blob = new Blob([json], { type: 'application/json' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `filament-${new Date().toLocaleDateString('sv')}.json`
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 2000)
    try {
      await navigator.clipboard.writeText(json)
      notify(t('Резервна копія збережена і скопійована'))
    } catch {
      notify(t('Резервну копію збережено'))
    }
  }

  async function doImport(f: File) {
    try {
      const n = await importJson(await f.text())
      notify(t('Імпортовано котушок: {n}', { n }))
    } catch (e) {
      notify(t('Не вдалося імпортувати: ') + (e as Error).message)
    }
  }

  return (
    <Sheet
      title={t('Налаштування')}
      onClose={onClose}
      footer={
        <>
          <span className="grow" />
          <button
            className="primary"
            onClick={async () => {
              await persist()
              notify(t('Збережено'))
              onClose()
            }}
          >
            {t('Зберегти')}
          </button>
        </>
      }
    >
      {!ready ? <p className="muted center">{t('Завантаження…')}</p> : <>
      <section className="set">
        <h3>{t('Мова')}</h3>
        <div className="row">
          {LANGS.map(([code, label]) => (
            <button key={code} className={'chip' + (lang === code ? ' on' : '')} onClick={() => setLang(code)}>
              {label}
            </button>
          ))}
        </div>
      </section>

      <section className="set">
        <h3>{t('Синхронізація')}</h3>
        <p className="muted">{t('Необов’язково. Дані завжди зберігаються на цьому пристрої, сервер лише обмінюється змінами між пристроями.')}</p>
        <label className="field">
          <span>{t('Адреса сервера')}</span>
          <input id="set-url" inputMode="url" placeholder="https://filament.example.com" value={serverUrl} onChange={(e) => setServerUrl(e.target.value)} />
        </label>
        <label className="field">
          <span>{t('Ключ доступу')}</span>
          <input id="set-key" type="password" autoComplete="off" value={token} onChange={(e) => setToken(e.target.value)} />
        </label>
        <div className="row">
          <button onClick={sync} disabled={!serverUrl || busy}>{busy ? t('Синхронізую…') : t('Синхронізувати зараз')}</button>
          <span className="muted small">{last ? t('Остання: {t}', { t: new Date(last).toLocaleString(locale()) }) : t('Ще не синхронізувалось')}</span>
        </div>
      </section>

      <section className="set">
        <h3>{t('Каталог Bambu Lab')}</h3>
        <p className="muted">
          {t('{c} з кодами етикеток і {m} із температурами. Джерело: профілі Bambu Studio на GitHub, оновлено {d}.', {
            c: colorsN(cat.colors.length),
            m: materialsN(cat.materials.length),
            d: new Date(cat.fetchedAt).toLocaleDateString(locale()),
          })}
        </p>
        <div className="row">
          <button onClick={updateCatalog} disabled={catBusy}>{catBusy ? t('Завантажую…') : t('Оновити з GitHub')}</button>
        </div>
      </section>

      <section className="set">
        <h3>{t('Покращення розпізнавання')}</h3>
        <label className="field check">
          <input
            id="set-samples"
            type="checkbox"
            checked={collect}
            onChange={async (e) => {
              await setCollecting(e.target.checked)
              setCollect(e.target.checked)
            }}
          />
          <span>{t('Зберігати етикетки зі сканувань')}</span>
        </label>
        <p className="muted small">
          {t('Вимкнено за замовчуванням. Зберігаються лише вирізані білі етикетки, без решти фото, і лише на цьому телефоні (до {n}). Нікуди не надсилаються самі: поділитися ними можеш лише ти.', { n: 200 })}
        </p>
        <div className="row">
          <button onClick={shareSamples} disabled={!samples}>{t('Поділитися')} {samples || ''}</button>
          <button
            className="ghost"
            disabled={!samples}
            onClick={async () => {
              await clearSamples()
              setSamples(0)
            }}
          >
            {t('Очистити')}
          </button>
        </div>
      </section>

      <section className="set">
        <h3>{t('Посилання на мітках')}</h3>
        <p className="muted">{t('Адреса, яку записуємо на NFC-наліпки та QR. Якщо розмістиш додаток в інтернеті, впиши його адресу — тоді мітка відкриє котушку навіть на телефоні без додатку.')}</p>
        <label className="field">
          <span>{t('Базова адреса (порожньо — автоматично)')}</span>
          <input id="set-base" inputMode="url" placeholder="https://filament.example.com/" value={base} onChange={(e) => setBase(e.target.value)} />
        </label>
      </section>

      <section className="set">
        <h3>{t('Резервна копія')}</h3>
        <div className="row">
          <button onClick={doExport}>{t('Експорт JSON')}</button>
          <button className="ghost" onClick={() => file.current?.click()}>{t('Імпорт…')}</button>
          <input ref={file} type="file" accept="application/json,.json" hidden onChange={(e) => e.target.files?.[0] && doImport(e.target.files[0])} />
        </div>
      </section>
      <p className="muted small">Filamentory · {t('версія від')} {__BUILD__}</p>
      </>}
    </Sheet>
  )
}
