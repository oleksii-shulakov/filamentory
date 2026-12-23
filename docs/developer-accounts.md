# Акаунти розробника: Apple та Google Play

Як зареєструватися, щоб публікувати Filamentory (`ua.org.shulakov.filamentory`). Перевірено за офіційними сторінками станом на грудень 2026.

## Що вирішити заздалегідь

- **Фізична особа чи організація.** Для тебе як приватної особи (зокрема sole trader у Великій Британії) підходить **Individual**: він не потребує D-U-N-S і реєструється найшвидше. Продавцем у App Store буде твоє юридичне ім'я, як у паспорті. Organisation потрібна лише для зареєстрованої юрособи (наприклад, Ltd). Їй потрібен D-U-N-S (безкоштовний, але його оформлення може тривати до 30 днів), корпоративна пошта на домені компанії і публічний сайт.
- **Трейдер у ЄС (Digital Services Act).** Якщо ти «трейдер», тобто займаєшся цим як бізнесом, на сторінці застосунку в 27 країнах ЄС публічно показуються **адреса (або абонентська скринька), телефон і email**. Безкоштовний хобі-застосунок зазвичай можна позначити як non-trader: тоді контакти не публікуються, а покупцям у ЄС показується, що права споживача на угоду з тобою не поширюються. Це рішення ухвалюєш сам, Apple за тебе його не визначить. Google Play теж питає статус трейдера для ЄЕЗ і Великої Британії.
- **12 тестувальників для Google Play.** Новий персональний акаунт Google може вийти в продакшн лише після закритого тесту, у якому щонайменше 12 людей беруть участь 14 днів поспіль. Список охочих (сім'я, друзі, знайомі мейкери) варто підготувати заздалегідь.

---

## Apple Developer Program

**Вартість:** 99 USD на рік. Застосунок Apple Developer показує ціну в місцевій валюті. Підписка поновлюється автоматично, скасувати її можна не пізніше ніж за день до дати поновлення.

**Що потрібно:**
- Apple Account з **двофакторною автентифікацією**.
- Повнолітній вік у своїй країні.
- Справжнє юридичне ім'я, без псевдонімів (через інше ім'я схвалення затягується).
- Паспорт або інше державне посвідчення з фото.

### Реєстрація (найпростіше через застосунок Apple Developer)

1. Встанови **Apple Developer** з App Store на iPhone, iPad або Mac з Apple Silicon і онови його до останньої версії. Усю реєстрацію проходь на одному пристрої.
2. Увійди в iCloud тим Apple Account, на який реєструєшся. Двофакторна автентифікація має бути ввімкнена.
3. Відкрий вкладку **Account** і натисни **Enroll Now**.
4. Введи юридичне ім'я і телефон, потім сфотографуй паспорт або інше посвідчення. Apple перевіряє документ і не зберігає фото.
5. Вибери тип **Individual** і прийми ліцензійну угоду.
6. Оплати членство з картки, прив'язаної до Apple Account. Баланс подарункових карток не приймається.
7. Дочекайся листа-підтвердження. Якщо за 24 години після оплати листа немає, напиши в Apple Developer Support і вкажи Enrollment ID.

Через сайт `developer.apple.com/programs/enroll` теж можна зареєструватися. Але якщо платиш на сайті карткою, вона має бути на твоє ім'я (оплата в доларах), інакше Apple може попросити посвідчення окремо.

### Після схвалення: що зробити для Filamentory

1. **Угоди.** Відкрий App Store Connect → **Business** (Agreements) і прийми актуальну Apple Developer Program License Agreement. Безкоштовний застосунок без вбудованих покупок покриває саме ця угода. **Paid Apps Agreement** з банківськими і податковими даними потрібна лише для платного застосунку або вбудованих покупок.
2. **App ID з NFC.** Відкрий developer.apple.com → Account → **Certificates, Identifiers & Profiles** → Identifiers → **+** → App IDs → App.
   - Description: `Filamentory`.
   - Bundle ID: Explicit, `ua.org.shulakov.filamentory`.
   - У Capabilities познач **NFC Tag Reading**.
   - Збережи.
3. **Підпис у Xcode.** Відкрий `app/ios/App/App.xcodeproj` → таргет App → **Signing & Capabilities** → вибери свою команду (Team) і залиш «Automatically manage signing». Перевір, що є capability **Near Field Communication Tag Reading** і що використовується `App.entitlements`.
4. **Запис застосунку.** У App Store Connect → **Apps** → **+** → New App вкажи:
   - Platform: iOS.
   - Name: `Filamentory`.
   - Primary language: English (UK) або Ukrainian.
   - Bundle ID: `ua.org.shulakov.filamentory`.
   - SKU: довільний, наприклад `filamentory-ios`.
5. **Статус трейдера ЄС.** App Store Connect → Business → **Digital Services Act**.
   - Non-trader: просто познач це.
   - Trader: введи адресу (або P.O. Box), телефон і email. Телефон і пошта перевіряються кодом. Також потрібен документ, що підтверджує ім'я та адресу: для P.O. Box ще й рахунок або квитанція, що пов'язує тебе з нею.
   - Поки статус не вказано або не перевірено, застосунок у країнах ЄС недоступний.
6. Далі за інструкцією публікації: збірка в Xcode → Archive → завантаження в App Store Connect → TestFlight → подача на рецензію.

---

## Google Play Console

**Вартість:** одноразово 25 USD. Приймаються картки Visa, Mastercard, American Express і Visa Electron. Передплачені картки не приймаються.

1. Зайди на `play.google.com/console/signup` з Google Account (вік від 18 років).
2. Вибери тип акаунта **Personal**. Organisation потребує D-U-N-S.
3. Вкажи:
   - ім'я розробника (його видно в магазині, можна змінити пізніше);
   - юридичне ім'я та адресу з платіжного профілю Google;
   - контактні email і телефон.
   Контакти перевіряються одноразовими кодами.
4. Прийми Developer Distribution Agreement і сплати внесок.
5. **Перевірка особи:** Google може попросити державне посвідчення і картку на твоє ім'я. Якщо дані не підтвердяться, внесок не повертається.
6. **Перевірка Android-пристрою:** встанови застосунок **Play Console** на Android-телефон і підтверди доступ до пристрою. Для персонального акаунта це обов'язково.
7. Вкажи **статус трейдера** для ЄЕЗ і Великої Британії (ті самі міркування, що й для Apple).
8. **Закритий тест перед публікацією.** Це правило для персональних акаунтів, створених після 13.11.2023.
   - Створи застосунок `ua.org.shulakov.filamentory`, заповни сторінку в магазині і завантаж збірку AAB у **Closed testing**.
   - Додай щонайменше **12 тестувальників**. Вони мають бути в тесті **14 днів поспіль**. Якщо хтось вийде з тесту, його відлік почнеться заново.
   - Після цього на Dashboard натисни **Apply for production**. Розгляд зазвичай триває до 7 днів.

---

## Підсумок за часом і грошима

| | Apple | Google Play |
|---|---|---|
| Внесок | 99 USD на рік | 25 USD одноразово |
| Тип для тебе | Individual | Personal |
| Перевірка | фото паспорта в застосунку Apple Developer | посвідчення і картка; Android-пристрій |
| До першої публікації | після схвалення одразу можна подавати; рецензія застосунку зазвичай 1–2 дні | закритий тест 12 тестувальників × 14 днів, потім до 7 днів на розгляд |
| Публічні дані | юридичне ім'я як продавець; для трейдера в ЄС ще адреса, телефон, email | юридичне ім'я; для трейдера ще контакти |

## Джерела

- [Apple: Account Help — Enrollment](https://developer.apple.com/support/enrollment/)
- [Apple: Enrolling and verifying with the Apple Developer app](https://developer.apple.com/support/app-account)
- [Apple: Sign and update agreements](https://developer.apple.com/help/app-store-connect/manage-agreements/sign-and-update-agreements)
- [Apple: Register an App ID](https://developer.apple.com/help/account/identifiers/register-an-app-id)
- [Apple: Enable app capabilities](https://developer.apple.com/help/account/identifiers/enable-app-capabilities)
- [Apple: EU Digital Services Act trader requirements](https://developer.apple.com/help/app-store-connect/manage-compliance-information/manage-european-union-digital-services-act-trader-requirements)
- [Google: Get started with Play Console (реєстрація, внесок, перевірка)](https://support.google.com/googleplay/android-developer/answer/6112435?hl=en-GB)
- [Google: Required information to create a Play Console developer account](https://support.google.com/googleplay/android-developer/answer/13628312)
- [Google: App testing requirements for new personal developer accounts](https://support.google.com/googleplay/android-developer/answer/14151465?hl=en-GB)
