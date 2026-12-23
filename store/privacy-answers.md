# Відповіді на анкети приватності

Застосунок не має сервера розробника, аналітики, реклами чи облікових записів. Усі дані на пристрої; синхронізація — лише з сервером, який користувач сам вказав. Тому в обох сторах відповідь — «дані не збираються».

## App Store Connect → App Privacy

- **Do you or your third-party partners collect data from this app?** → **No, we do not collect data from this app.**
- Результат на сторінці: **Data Not Collected**.
- **Privacy Policy URL**: адреса, де викладено `privacy-policy.html` (наприклад, `https://shulakov.org.ua/filamentory/privacy`).
- **Tracking** (App Tracking Transparency): не використовується.

## App Store Connect → інше

- **Export compliance** (шифрування): уже вказано в збірці `ITSAppUsesNonExemptEncryption = NO` — застосунок використовує лише стандартний HTTPS, питання при кожному завантаженні не з'являтиметься.
- **Age rating**: на всі питання «None / No» → **4+**.
- **Content rights**: не містить чужого контенту, на який потрібні права (каталог кольорів — публічні дані з відкритого репозиторію Bambu Studio; торгову марку вжито описово).
- **App Review notes** (англійською, вставити в поле Notes):
  > No login is required. To try the app: tap "+ Add", open "Filament", pick any colour, Save. NFC: open a spool → "Write NFC sticker" (needs an NTAG213/215 sticker); without a tag, the QR code on the same screen opens the spool. Camera is used only to read a spool label on-device. Sync is optional and uses a server the user configures; it is off by default.

## Google Play Console → App content

- **Privacy policy**: та сама адреса.
- **Ads**: No, the app does not contain ads.
- **App access**: All functionality is available without special access.
- **Content rating** (анкета IARC): категорія Utility/Productivity, усі відповіді «No» → Everyone / PEGI 3.
- **Target audience**: 18+ (або 13+); не для дітей → не потрапляє під Families Policy.
- **News app**: No. **Government app**: No. **Financial features**: none. **Health**: none.
- **Data safety**:
  - Does your app collect or share any of the required user data types? → **No**.
  - Пояснення: дані зберігаються лише на пристрої (Google не вважає це «collection»); синхронізація — з сервером, який вказує сам користувач, а не розробник.
  - Is all of the user data collected by your app encrypted in transit? → не застосовується (дані не збираються).
  - Do you provide a way for users to request that their data is deleted? → не застосовується; дані видаляються в застосунку або разом із ним.
- **Permissions**: CAMERA (фото етикетки), NFC (мітки на котушках), INTERNET (оновлення каталогу, синхронізація за бажанням). Додаткових декларацій ці дозволи не потребують.
