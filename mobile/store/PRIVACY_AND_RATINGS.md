# B14 — Store privacy answers, data-safety form and content rating (drafts)

Source of every answer: **privacy notice v16-2026-11-25** (`src/config/legal-drafts.js`, `LEGAL_DRAFT_DOCUMENT_IDS_TG_NOTICE`,
approved 25/11/2026), read on 30/11/2026. Nothing below adds a processing that the notice does not describe. Where the notice and
the code disagree, or a feature is « lorsque cette fonction est ouverte », the line is marked **TO CONFIRM** and must be settled by
the owner before submission. Drafts: the owner submits them himself in Play Console / App Store Connect.

What the apps add to the website: nothing. They are shells that display https://www.accesdirectaide.fr (Capacitor, `mobile/`). They
contain no SDK, no analytics, no advertising identifier, no push service, no location, camera or microphone permission on Android
(iOS declares camera/microphone purpose strings only because the system file picker can offer « Take a photo »). WebView cookies and
storage are excluded from Android backup and device transfer. So the store answers = what the website processes.

## 1. Apple — App Privacy (« nutrition label »)

Tracking (App Tracking Transparency): **No** — no data is used to track people across other companies' apps or websites (notice: no
audience measurement during the public beta, no advertising).

| Apple data type | Collected? | Linked to the user? | Purpose (Apple wording) | Notice v16 reference |
|---|---|---|---|---|
| Contact Info › Email Address | Yes (only with an account; the app works without one) | Yes | App Functionality | P2, P10a |
| Identifiers › User ID | Yes (account identifier) | Yes | App Functionality | P2, § 4 « Compte » |
| User Content › Other User Content | Yes — Mon Parcours steps (closed lists, no free text) | Yes | App Functionality | P17 |
| Usage Data › Product Interaction | Yes — daily counts of closed-list codes (Observatoire), no identity, no IP, no time | No | Analytics | P20 |
| Diagnostics › Crash Data | **TO CONFIRM** — `src/observability/initSentry.js` sends errors to Sentry (EU) on Production when `VITE_SENTRY_DSN` is set; notice v16 § 6 does not list Sentry | No | App Functionality | not in v16 |
| Other Data (security) | Yes — IP address in rate-limit counters (minutes) and security / administration logs (12 months) | No | App Functionality (security) | P1, P14, § 4 |
| Not collected (sent but not stored) | Questionnaire answers for the indicative calculation (P18), assistant questions (P19) | — | — | P18, P19 « n'y sont pas enregistrées », « nous n'enregistrons pas la conversation » |

Only when the feature is opened (not in the first submission; update the label before opening): Web Push subscription (P10c),
Telegram (P10d), appointments and their messages (P5, P29), Mon Coffre / shared files incl. health documents (P28–P31, Health &
Fitness › Health), household (P24), trusted persons (P25), legal protection (P27), events (accessibility need = sensitive), testimonies
and stories (User Content), job offers (P32).

Privacy policy URL: https://www.accesdirectaide.fr/politique-confidentialite — **TO CONFIRM** that the page in force on Production
is the v16 notice (the drafts are hidden until `VITE_LEGAL_DOCS_APPROVED_VERSION` names them).

Account deletion (App Review 5.1.1(v)): an account can be created in the app, so deletion must start in the app — it does (Mon Espace
› delete my account; a person verifies the request and erases within one month, § 4 « Compte »). Mention it in the review notes.

## 2. Google Play — Data safety form

- Does your app collect or share any of the required user data types? **Yes** (collect). **Shared: No** — the providers in § 6
  (Vercel, Neon, Upstash, Mailjet, Scaleway, Cloudflare, Microsoft, 8x8, Scalingo) act as processors, which Play does not count as
  sharing.
- Is all collected data encrypted in transit? **Yes** (HTTPS only; cleartext disabled in the app).
- Do you provide a way for users to request that their data is deleted? **Yes** — in the app (Mon Espace) and by the contact address.
  Play also requires a **web link** explaining deletion for people who no longer have the app: **TO CONFIRM** which public URL
  (proposal: the privacy policy section « Vos droits », or a dedicated public page to add).

| Play data type | Collected | Optional? | Purposes | Notice v16 |
|---|---|---|---|---|
| Personal info › Email address | Yes | Optional (account only) | Account management, App functionality | P2, P10a |
| Personal info › User IDs | Yes | Optional (account only) | Account management | P2 |
| App activity › Other user-generated content | Yes (Mon Parcours) | Optional | App functionality | P17 |
| App activity › App interactions | Yes, anonymous daily counts | Not optional (no identity collected) | Analytics | P20 |
| App info and performance › Crash logs | **TO CONFIRM** (Sentry, see Apple table) | — | App functionality | not in v16 |
| Device or other IDs | No (an IP address is not a device ID; it is used for security — mention under « Fraud prevention, security, and compliance » if Play asks) | — | Security | P1, P14 |
| Location, Financial info, Health and fitness, Messages, Photos and videos, Audio, Files and docs, Calendar, Contacts, Web browsing | No in the first submission | — | — | (opened later: update the form first) |

Questionnaire and assistant: processed ephemerally (Play: « processed ephemerally » = not collected) — P18, P19.

## 3. Content rating

### Google Play (IARC questionnaire)
- Category: **Reference, News, or Educational** (not a game, not social networking: no user-to-user communication is open).
- Violence, fear, sexuality, language, controlled substances, gambling, crude humour: **No**. The situation pages list emergency
  numbers and help for danger situations (« Je n'ai pas d'endroit où dormir », « Un enfant est en danger ») as factual orientation —
  answer « No » to depictions; mention it in the description of the app's purpose if asked.
- Users interact or exchange content: **No** for the first submission (appointment messaging, testimonies and stories are closed;
  answer « Yes » before opening them).
- Shares user location with others: **No**. Digital purchases: **No**. Unrestricted internet: **No** (the WebView stays on
  accesdirectaide.fr; other links open in the system browser).
- Expected result: PEGI 3 / USK 0 / ESRB Everyone (IARC decides).
- Target audience and content (Play « App content »): **18 and over** only — an account requires the « 18 ans ou plus »
  declaration (P2) and minors' accounts are not open (P26). This keeps the app outside the Families policy.

### Apple (age rating questionnaire, required since 31/01/2026)
- All content descriptors: **None**, except « Medical or Treatment Information »: **TO CONFIRM** — the app explains health-insurance
  rights and orients to services; it gives no medical advice (P19). Proposed answer: None.
- Unrestricted web access: **No**. User-generated content / messaging: **No** for the first submission.
- In-app controls (parental controls, age assurance): None. Expected rating: 4+ (the 18+ account rule is stated in the terms, not as
  an App Store age gate).

## 4. Review notes (both stores)

« AccesDirectAide is an information service about French social rights in Strasbourg (public beta). It is not a government app and
does not act on behalf of any public body; every sheet cites its official source (Service-Public.fr, Légifrance). The app shows the
website https://www.accesdirectaide.fr with native offline handling (bundled offline page with emergency numbers), App Links /
Universal Links, and system browser for external links. No sign-in is needed to review the information pages; account deletion is
available in Mon Espace. »

Apple guideline 4.2 (minimum functionality: « elevate it beyond a repackaged website ») is the main review risk of a web shell;
see the owner package for the mitigation and the fallback.
