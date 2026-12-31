import { useSyncExternalStore } from 'react'

/**
 * Two UI languages. Ukrainian strings are the source text and the keys; English lives in EN below.
 * t('Залишок: {g} г', { g: 750 })  →  "Remaining: 750 g" in English.
 * A missing English entry falls back to Ukrainian, so nothing ever shows blank.
 */
export type Lang = 'uk' | 'en'
export const LANGS: [Lang, string][] = [
  ['uk', 'Українська'],
  ['en', 'English'],
]

function detect(): Lang {
  try {
    const saved = localStorage.getItem('lang')
    if (saved === 'uk' || saved === 'en') return saved
  } catch {
    /* storage unavailable */
  }
  const nav = (typeof navigator !== 'undefined' && navigator.language) || 'uk'
  return /^(uk|ru|be)\b/i.test(nav) ? 'uk' : 'en'
}

let lang: Lang = detect()
const listeners = new Set<() => void>()

export const getLang = () => lang
export const locale = () => (lang === 'uk' ? 'uk-UA' : 'en-GB')

export function setLang(l: Lang) {
  lang = l
  try {
    localStorage.setItem('lang', l)
  } catch {
    /* ignore */
  }
  applyDocument()
  listeners.forEach((f) => f())
}

function applyDocument() {
  if (typeof document === 'undefined') return
  document.documentElement.lang = lang
  document.title = 'Filamentory'
}

/** Re-render a component when the language changes. */
export function useLang(): Lang {
  return useSyncExternalStore(
    (f) => (listeners.add(f), () => listeners.delete(f)),
    () => lang,
    () => lang,
  )
}

export function t(text: string, vars?: Record<string, string | number>): string {
  let out = lang === 'en' ? (EN[text] ?? text) : text
  if (vars) for (const [k, v] of Object.entries(vars)) out = out.split(`{${k}}`).join(String(v))
  return out
}

/** Count with the right word form: tn(5, ['колір','кольори','кольорів'], ['colour','colours']) */
export function tn(n: number, uk: [string, string, string], en: [string, string]): string {
  if (lang === 'en') return `${n} ${n === 1 ? en[0] : en[1]}`
  const d = n % 10, h = n % 100
  return `${n} ${d === 1 && h !== 11 ? uk[0] : d >= 2 && d <= 4 && (h < 12 || h > 14) ? uk[1] : uk[2]}`
}

const EN: Record<string, string> = {
  // header, filters, list
  'Філамент': 'Filament',
  'Налаштування': 'Settings',
  'Котушок': 'Spools',
  'Залишок': 'Remaining',
  'кг': 'kg',
  'г': 'g',
  'Закінчуються': 'Running low',
  'Пошук: колір, матеріал, місце…': 'Search: colour, material, place…',
  'Усі': 'All',
  'Місце': 'Location',
  'Усі місця': 'All locations',
  'Сортування': 'Sort',
  'За місцем': 'By location',
  'За кольором': 'By colour',
  'За залишком': 'By amount left',
  'За матеріалом': 'By material',
  'Нові спершу': 'Newest first',
  'Мало': 'Low',
  'Порожні': 'Empty',
  'Завантаження…': 'Loading…',
  'Каталог порожній': 'No spools yet',
  'Сфотографуй етикетку котушки або додай вручну. Усе зберігається на цьому пристрої.':
    'Take a photo of a spool label or add one by hand. Everything is stored on this device.',
  'Нічого не знайдено за цими фільтрами.': 'Nothing matches these filters.',
  'Без назви': 'Unnamed',
  'Без місця': 'No location',
  'нова': 'new',
  'Фото етикетки': 'Scan label',
  'Камера': 'Camera',
  'Скан': 'Scan',
  'Зчитати NFC-мітку котушки': 'Read a spool NFC tag',
  'Сканувати камерою або вибрати фото': 'Scan with the camera or pick photos',
  'Вручну': 'Manual',
  'Код кольору прочитано, але матеріал на етикетці не підтвердився. Перевір філамент.': 'Colour code read, but the material on the label did not match. Check the filament.',
  'Розпізнано лише за назвою, без коду. Перевір матеріал і колір.': 'Recognised by name only, no code. Check material and colour.',
  'Етикетку не розпізнано. Заповни дані вручну.': 'Label not recognised. Fill in the details.',
  'це фото': 'this photo',
  'усього': 'total',
  'Вибрати': 'Select',
  'Готово': 'Done',
  'Зняти всі': 'Select none',
  'Усі ({n})': 'All ({n})',
  'Видалено котушок: {n}': 'Spools deleted: {n}',
  'Сканер': 'Scan',
  'Фото': 'Photo',
  'Сканувати коробки камерою наживо': 'Scan boxes live with the camera',
  'Сфотографувати або вибрати фото з альбому': 'Take or pick photos',
  'Цієї котушки немає в каталозі': 'This spool is not in the catalogue',
  'Запускаю камеру…': 'Starting the camera…',
  'Немає доступу до камери: ': 'No camera access: ',
  'Готую розпізнавання…': 'Preparing recognition…',
  'Наведи на етикетку або штрихкод': 'Point at a label or barcode',
  'Додано котушок: {n}': 'Spools added: {n}',
  'Ліхтарик': 'Torch',
  'рефіл': 'refill',
  'Ця котушка вже тут': 'This spool is already here',
  'вже переміщено': 'already moved',
  'Фото {i}': 'Photo {i}',
  'Фото: {n} · розпізнано {ok}': 'Photos: {n} · recognised {ok}',
  'не розпізнано {n}': 'not recognised {n}',
  'не розпізнано — не переміщено': 'not recognised, not moved',
  'Увімкнути камеру': 'Turn the camera on',
  'Камера вимкнена': 'Camera off',
  'Перемістити за фото з альбому': 'Move by photos from the library',
  'немає в каталозі': 'not in the catalogue',
  'Переміщено в «{place}»: {n}': 'Moved to "{place}": {n}',
  'Прибрати': 'Remove',
  '«Перемістити»: вибери нове місце й скануй коробки, які переносиш, камерою або кнопкою «Фото» (одне фото — одна коробка). Котушки з каталогу змінять місце, відсутні в каталозі додаються, лише якщо поставиш галочку.': '"Move": choose the new place and scan the boxes you are carrying, with the camera or the "Photos" button (one photo, one box). Spools from the catalogue change place; boxes not in the catalogue are only added if you tick it.',
  'Що робити': 'What to do',
  'Перемістити': 'Move',
  'Вибери нижче, куди переносиш, і скануй коробки.': 'Choose below where you are moving them, then scan the boxes.',
  'Додати відсутні ({n}) у нове місце': 'Add the missing ones ({n}) at the new place',
  'Для {k} не відомо, котушка чи рефіл.': 'For {k} it is not known whether it is a spool or a refill.',
  'Перевірити кожну': 'Check each',
  'Нова': 'New',
  'Зберегти котушки': 'Save spools',
  'Зберегти {n}': 'Save {n}',
  'Можна швидко пройтися по кожній коробці: котушка чи рефіл, нова чи вже відкрита і скільки лишилось.': 'You can quickly go through each box: spool or refill, sealed or already opened, and how much is left.',
  'Для {k} не відомо, котушка це чи рефіл. Без перевірки їх буде збережено як «з котушкою».': 'For {k} it is not known whether it is a spool or a refill. Without checking they are saved as "with spool".',
  'Пройтися по кожній': 'Go through each',
  'Зберегти як нові': 'Save as new',
  'Назад до сканування': 'Back to scanning',
  'Перевірка котушок': 'Check spools',
  'Пропустити решту': 'Skip the rest',
  'Що в коробці?': "What's in the box?",
  'З котушкою': 'With spool',
  'Рефіл': 'Refill',
  'SKU не прочитано: вибери вручну (на рефілі артикул закінчується на SPLFREE).': 'SKU not read: choose by hand (on a refill the SKU ends in SPLFREE).',
  'Назад': 'Back',
  'Далі': 'Next',
  'котушка': 'spool',
  'Як сканувати': 'How to scan',
  'Наведи на штрихкод або білу етикетку з кодом кольору. «Пік-пік» — котушку розпізнано точно.': 'Point at the barcode or the white label with the colour code. A beep-beep means the spool was recognised exactly.',
  'Котушка чи рефіл, Bambu Lab пише лише в артикулі (SKU): …-SPL — з котушкою, …-SPLFREE — рефіл.': 'Bambu Lab prints spool or refill only in the SKU: …-SPL is with a spool, …-SPLFREE is a refill.',
  'На коробках з котушкою SKU під штрихкодом. На рефілах — на іншому боці етикетки: поверни коробку, і запис уточниться.': 'On spool boxes the SKU is under the barcode. On refills it is on the other side of the label: turn the box over and the entry is completed.',
  "Після цього штрихкод запам'ятовується: такі ж коробки далі розпізнаються одразу.": "The barcode is then remembered: the same boxes are recognised instantly after that.",
  'Зрозуміло': 'Got it',
  'Котушка чи рефіл? Поверни коробку стороною з SKU або вибери нижче.': 'Spool or refill? Turn the box to its SKU side, or choose below.',
  'Дві сторони однієї коробки: колір за штрихкодом, котушка чи рефіл за SKU': 'Two sides of one box: colour from the barcode, spool or refill from the SKU',
  'котушка чи рефіл — перевір: SKU на іншому боці етикетки': 'spool or refill — check it: the SKU is on the other side of the label',
  'Покращення розпізнавання': 'Improve recognition',
  'Зберігати етикетки зі сканувань': 'Keep labels from scans',
  'Вимкнено за замовчуванням. Зберігаються лише вирізані білі етикетки, без решти фото, і лише на цьому телефоні (до {n}). Нікуди не надсилаються самі: поділитися ними можеш лише ти.': 'Off by default. Only the cut-out white labels are kept, not the rest of the photo, and only on this phone (up to {n}). Nothing is sent by itself: only you can share them.',
  'Поділитися': 'Share',
  'Очистити': 'Clear',
  'Етикетки для покращення розпізнавання Filamentory. Надішли на oleksii@shulakov.org.ua': 'Labels to improve Filamentory recognition. Please send to oleksii@shulakov.org.ua',
  'Менше': 'Fewer',
  'Більше': 'More',
  'версія від': 'version of',
  'Альбом': 'Photos',
  'Сфотографувати етикетку': 'Take a photo of the label',
  'Вибрати фото з альбому': 'Pick photos from the library',
  'Фото {i} з {n}': 'Photo {i} of {n}',
  'Додати вручну': 'Add by hand',
  '+ Вручну': '+ Add',
  'Читаю етикетку… {p}%': 'Reading the label… {p}%',
  'Перший раз завантажується модуль розпізнавання.': 'The first time, the recognition module loads.',
  'Піднеси телефон до мітки на котушці…': 'Hold your phone to the spool tag…',
  'Ця мітка ще не прив’язана до жодної котушки.': 'This tag is not linked to any spool yet.',
  'Номер мітки:': 'Tag ID:',
  'Нова котушка з цією міткою': 'New spool with this tag',
  'Сканувати ще': 'Scan again',
  'Повернути': 'Undo',
  'Котушку з цієї мітки не знайдено на цьому пристрої': 'The spool for this tag is not on this device',
  '«{name}» видалено': '“{name}” deleted',
  'Перевір розпізнане і збережи': 'Check what was recognised and save',
  'Розпізнано за артикулом — перевір і збережи': 'Recognised by the SKU — check and save',
  'Розпізнано за штрихкодом — перевір і збережи': 'Recognised by the barcode — check and save',
  'Розпізнано за кодом кольору — перевір і збережи': 'Recognised by the colour code — check and save',
  'Розпізнано за назвою — перевір колір і збережи': 'Recognised by name — check the colour and save',
  'Не вдалося розпізнати — заповни вручну': 'Could not recognise it — fill in by hand',
  'Помилка розпізнавання: ': 'Recognition error: ',
  'Не вдалося прочитати мітку': 'Could not read the tag',
  'Закрити': 'Close',

  // editor
  'Нова котушка': 'New spool',
  'Котушка': 'Spool',
  'Запакована': 'Sealed',
  'Відкрита': 'Opened',
  'Закінчилась': 'Used up',
  'Видалити': 'Delete',
  'Скасувати': 'Cancel',
  'Зберегти': 'Save',
  'Залишок, %': 'Remaining, %',
  '{r} г з {n} г': '{r} g of {n} g',
  'Зважити: вага котушки з філаментом, г': 'Weigh: spool with filament, g',
  'наприклад 742': 'e.g. 742',
  'Порахувати': 'Calculate',
  'Залишок: {g} г': 'Remaining: {g} g',
  'Матеріал': 'Material',
  'Виробник': 'Brand',
  'Колір': 'Colour',
  'назва або код 10100': 'name or code 10100',
  'Відтінок': 'Shade',
  'Стан': 'Status',
  'Нетто, г': 'Net weight, g',
  'Порожня котушка, г': 'Empty spool, g',
  'Сушив': 'Dried on',
  'Очистити дату': 'Clear date',
  'Сьогодні': 'Today',
  'Рефіл (без котушки)': 'Refill (no spool)',
  'Код кольору': 'Colour code',
  'Сопло {a}–{b} °C': 'Nozzle {a}–{b} °C',
  'Стіл {t} °C': 'Bed {t} °C',
  '{d} г/см³': '{d} g/cm³',
  'Нотатки': 'Notes',
  'Мітка на котушці': 'Spool tag',
  'Прив’язана мітка': 'Linked tag',
  'Наклей NFC-наліпку NTAG213/215 і запиши на неї посилання. Торкнешся телефоном — відкриється ця котушка.':
    'Stick an NTAG213/215 NFC sticker on the spool and write the link to it. Tap it with your phone to open this spool.',
  'Піднеси телефон до наліпки…': 'Hold your phone to the sticker…',
  'Записати NFC-наліпку': 'Write NFC sticker',
  'Прив’язати наявну мітку': 'Link existing tag',
  'NFC тут недоступний (iPhone у браузері або комп’ютер). Працює в додатку на iOS/Android і в Chrome на Android. Поки що — QR-код:':
    'NFC is not available here (iPhone browser or computer). It works in the iOS/Android app and in Chrome on Android. Meanwhile, use the QR code:',
  'QR-код котушки': 'Spool QR code',
  'Посилання для мітки або QR': 'Link for a tag or QR',
  'Копіювати': 'Copy',
  'Розпізнаний текст етикетки': 'Recognised label text',
  'Мітку записано': 'Tag written',
  'Не вдалося записати': 'Could not write',
  'Мітка не повідомила свій номер': 'The tag did not report its ID',
  'Мітку прив’язано — не забудь зберегти': 'Tag linked — remember to save',
  'Не вдалося прочитати': 'Could not read',
  'Посилання скопійовано': 'Link copied',
  'Не вдалося скопіювати': 'Could not copy',

  'З каталогу Bambu Lab: матеріал і колір змінюються через «Філамент».':
    'From the Bambu Lab catalogue: change material and colour with “Filament”.',
  'Відв’язати від каталогу': 'Unlink from catalogue',

  // filament picker
  'Вибрати філамент': 'Choose filament',
  '{n} кольорів Bambu Lab': '{n} Bambu Lab colours',
  'Пошук: колір, матеріал або код': 'Search: colour, material or code',
  'Усі матеріали ({n})': 'All materials ({n})',
  'Нічого не знайдено': 'Nothing found',

  // material and location selects
  'Підтримки': 'Supports',
  'Вибери матеріал': 'Choose material',
  'Інший…': 'Other…',
  'Напр. eSUN PLA+': 'e.g. eSUN PLA+',
  '+ Нове місце…': '+ New location…',
  'Редагувати список…': 'Edit list…',
  'Напр. Сухобокс 2': 'e.g. Dry box 2',
  'Додати': 'Add',
  'Назва місця {l}': 'Location name {l}',
  'Видалити {l}': 'Delete {l}',
  '{n} шт.': '{n} pcs',
  'Перейменування переносить усі котушки на нове місце. Видалити можна лише порожнє місце.':
    'Renaming moves all spools to the new name. Only an empty location can be deleted.',
  'Перейменовано, котушок перенесено: {n}': 'Renamed, spools moved: {n}',
  'Перейменовано': 'Renamed',
  'Сухобокс': 'Dry box',
  'Полиця': 'Shelf',

  // settings
  'Мова': 'Language',
  'Синхронізовано: надіслано {s}, отримано {r}': 'Synced: sent {s}, received {r}',
  'Каталог оновлено: {c}, {m}': 'Catalogue updated: {c}, {m}',
  'Не вдалося оновити каталог: ': 'Could not update the catalogue: ',
  'Резервна копія збережена і скопійована': 'Backup saved and copied',
  'Резервну копію збережено': 'Backup saved',
  'Імпортовано котушок: {n}': 'Spools imported: {n}',
  'Не вдалося імпортувати: ': 'Import failed: ',
  'Збережено': 'Saved',
  'Синхронізація': 'Sync',
  'Необов’язково. Дані завжди зберігаються на цьому пристрої, сервер лише обмінюється змінами між пристроями.':
    'Optional. Data always stays on this device; the server only exchanges changes between devices.',
  'Адреса сервера': 'Server address',
  'Ключ доступу': 'Access key',
  'Синхронізую…': 'Syncing…',
  'Синхронізувати зараз': 'Sync now',
  'Остання: {t}': 'Last: {t}',
  'Ще не синхронізувалось': 'Not synced yet',
  'Каталог Bambu Lab': 'Bambu Lab catalogue',
  '{c} з кодами етикеток і {m} із температурами. Джерело: профілі Bambu Studio на GitHub, оновлено {d}.':
    '{c} with label codes and {m} with temperatures. Source: Bambu Studio profiles on GitHub, updated {d}.',
  'Завантажую…': 'Downloading…',
  'Оновити з GitHub': 'Update from GitHub',
  'Посилання на мітках': 'Links on tags',
  'Адреса, яку записуємо на NFC-наліпки та QR. Якщо розмістиш додаток в інтернеті, впиши його адресу — тоді мітка відкриє котушку навіть на телефоні без додатку.':
    'The address written to NFC stickers and QR codes. If you host the app online, enter its address so a tag opens the spool even on a phone without the app.',
  'Базова адреса (порожньо — автоматично)': 'Base address (empty = automatic)',
  'Резервна копія': 'Backup',
  'Експорт JSON': 'Export JSON',
  'Імпорт…': 'Import…',

  // errors from data / NFC layers
  'У файлі кольорів нічого не знайдено': 'No colours found in the file',
  'Невідомий формат файлу': 'Unknown file format',
  'Сервер синхронізації не налаштовано': 'Sync server is not set up',
  'Сервер відхилив токен': 'The server rejected the key',
  'Помилка сервера: ': 'Server error: ',
  'Не вдалося прочитати мітку — спробуй ще раз': 'Could not read the tag — try again',
  'NFC недоступний на цьому пристрої': 'NFC is not available on this device',
  'Піднеси телефон до наліпки, щоб записати': 'Hold your phone to the sticker to write it',
  'Піднеси телефон до мітки котушки': 'Hold your phone to the spool tag',
}

applyDocument()
