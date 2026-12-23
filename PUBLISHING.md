# Публікація Filamentory в App Store і Google Play

**Назва:** Filamentory · **ID:** `ua.org.shulakov.filamentory` · **Версія:** 1.0.0 (збірка 1)

Що вже зроблено в проєкті:
- нативні проєкти `app/android` і `app/ios` з цим ID і назвою;
- іконки і заставки для обох платформ (`app/assets/` — вихідники);
- дозволи NFC і камери з поясненнями, deep link `filamentory://`, NFC-entitlements для iOS;
- маніфест приватності iOS (`PrivacyInfo.xcprivacy`), відповідь про шифрування (`ITSAppUsesNonExemptEncryption = NO`);
- підпис релізу Android через `keystore.properties`;
- тексти для сторів українською та англійською, знімки екрана, графіка, політика конфіденційності — у `store/`.

Порядок дій нижче. Реєстрація акаунтів розписана окремо: [docs/developer-accounts.md](docs/developer-accounts.md).

---

## 0. Підготовка комп'ютера (Mac)

- **Node.js 24+** (його вимагає Capacitor CLI), `npm install` у папці `app/`.
- **Xcode** (остання версія з App Store) — для iOS.
- **Android Studio** — для Android (разом із ним встановиться JDK і Android SDK).
- Перевірка: `cd app && npm run build && npx cap sync && npm run native:config` — без помилок.

## 1. Політика конфіденційності онлайн

Обидва стори вимагають URL. Виклади `store/privacy-policy.html` на свій сайт, наприклад:
`https://shulakov.org.ua/filamentory/privacy` (або GitHub Pages). Перевір, що сторінка відкривається з телефона.
У політиці вказано email `oleksii@shulakov.org.ua` — заміни, якщо хочеш інший контакт.

## 2. Версії

Перед кожним завантаженням у стор:
1. У `app/package.json` збільш `"build"` на 1 (обов'язково для кожного завантаження) і за потреби `"version"` (бачать користувачі).
2. `cd app && npm run cap:sync` — збирає веб-частину, копіює її в нативні проєкти і проставляє версію в Android і iOS.

---

## 3. Google Play

### 3.1 Ключ підпису (один раз, зберігати назавжди)

```bash
cd app/android
keytool -genkeypair -v -keystore filamentory-upload.jks -alias upload \
  -keyalg RSA -keysize 2048 -validity 10000
```

Створи `app/android/keystore.properties`:

```properties
storeFile=../filamentory-upload.jks
storePassword=ПАРОЛЬ
keyAlias=upload
keyPassword=ПАРОЛЬ
```

Обидва файли вже в `.gitignore`. **Зроби резервну копію `.jks` і паролів** (наприклад, у менеджері паролів): це ключ завантаження, і з Play App Signing його можна відновити через підтримку Google, але це довго.

### 3.2 Збірка

```bash
cd app && npm run cap:sync
cd android && ./gradlew bundleRelease
```

Готовий файл: `app/android/app/build/outputs/bundle/release/app-release.aab`.
(Або в Android Studio: Build → Generate Signed App Bundle.)

### 3.3 Play Console

1. **Create app**: назва Filamentory, мова за замовчуванням English (United States) або українська, App, Free.
2. **App content** — заповни за `store/privacy-answers.md` (політика, реклама, доступ, рейтинг, цільова аудиторія, Data safety).
3. **Main store listing** — тексти з `store/listing.md`, іконка `store/icon-512-google-play.png`, графіка `store/feature-graphic-1024x500.png`, знімки `store/screenshots/*-android-phone-*.png`. Додай переклад українською.
4. **Testing → Closed testing**: створи трек, завантаж `.aab`, додай **щонайменше 12 тестувальників** (список email або Google Group). Вони мають прийняти запрошення і тримати застосунок встановленим **14 днів поспіль**. Це обов'язкова вимога для нових особистих акаунтів.
5. Після 14 днів: **Apply for production** → дай відповіді про тестування → чекай схвалення (до 7 днів) → Production → Create release → той самий або новіший `.aab` → Review → Publish.

---

## 4. App Store

### 4.1 Developer-портал (один раз)

1. Certificates, Identifiers & Profiles → Identifiers → **+** → App ID `ua.org.shulakov.filamentory`, увімкни **NFC Tag Reading**.
2. App Store Connect → Apps → **+** → New App: iOS, назва Filamentory, мова, Bundle ID зі списку, SKU `filamentory`.

### 4.2 Збірка і завантаження

```bash
cd app && npm run cap:sync && npx cap open ios
```

У Xcode:
1. Target **App** → Signing & Capabilities → увімкни *Automatically manage signing*, вибери свою **Team**. Переконайся, що є capability **Near Field Communication Tag Reading** (entitlements уже підключено; якщо Xcode її не показує — натисни **+ Capability** і додай).
2. Вгорі вибери пристрій **Any iOS Device (arm64)**.
3. **Product → Archive** → у вікні Organizer: **Distribute App → App Store Connect → Upload**.
4. Через 10–30 хвилин збірка з'явиться в App Store Connect → TestFlight. Встанови її собі через TestFlight і перевір NFC на справжньому iPhone (наліпка NTAG213/215).

### 4.3 Сторінка застосунку

1. **App Information**: категорія Utilities, Content Rights, Age Rating (усе «None» → 4+).
2. **Pricing and Availability**: Free, усі країни. Для ЄС — статус трейдера (див. `docs/developer-accounts.md`).
3. **App Privacy**: *Data Not Collected* + URL політики.
4. **Версія 1.0.0**: знімки `store/screenshots/*-iphone-6.9-*.png` і `*-ipad-13-*.png`, тексти з `store/listing.md` (додай локалізацію Ukrainian), вибери завантажену збірку, Review Notes з `store/privacy-answers.md`.
5. **Add for Review → Submit**. Перевірка зазвичай 1–2 доби.

---

## 5. Що може запитати перевірка і як відповісти

- **Apple 4.2 (мінімальна функціональність)**: застосунок працює офлайн, має камеру, NFC, каталог, синхронізацію — це не «обгортка сайту». У нотатках для перевірки вже описано, як усе спробувати.
- **Згадки Bambu Lab**: лише описово і з приміткою «не пов'язаний з Bambu Lab». Якщо попросять — прибери назву з опису, функціональність не зміниться.
- **NFC без мітки**: у нотатках указано, що QR-код на тому ж екрані відкриває котушку.

## 6. Чого не зроблено і чому

- Збірки `.aab` і `.ipa` тут не створено: для цього потрібні Android SDK, Xcode і твої ключі підпису. Команди вище роблять це на твоєму Mac.
- Universal Links (дотик iPhone до мітки без відкритого застосунку) потребують сайту з файлом `apple-app-site-association` — можна додати пізніше, коли буде хостинг веб-версії.
