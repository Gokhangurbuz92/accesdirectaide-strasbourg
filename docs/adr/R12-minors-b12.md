# R12 — B12: minors and legal guardian verification (+ AUD-402)

Date: 01/12/2026. Owner decision B12 of 30/11/2026 (`CONTROL/master/completion/OWNER_DECISIONS_B4_B21_2026-11-30.md`):
« Minors / guardian verification stay IN scope as work to finish: verification method, representation authority, access limits, required review;
implement and test what is technical. Do not open sensitive account/representation operations before conditions are met, but the temporary restriction
must not become a blanket ban on public information. »
Binding inputs: `LEGAL_READINESS_2026-12-01/PROFESSIONAL_SECRECY_AND_DATA_SHARING_MATRIX.md` (family tie ≠ legal representation; child protection is
not a platform flow), `RGPD_ACCOUNTABILITY_PACKAGE/07_PROCEDURE_DROITS_FR.md` (parental-authority requests checked outside the platform, no copy of a
document), `docs/adr/R11-crosscutting-mechanisms.md` §2 (M01 relations view, journey « minor + representative »), the existing C05 guardians,
`citizen.minor_accounts` (never openable), P27 legal protection (`legal-protection.js`, the model for an off-platform evidence review), the age policy
(`api/lib/agePolicy.js`, `api/_utils/age-policy.js`).

Status: built and tested in the LAB. **Migration 0069 (additive, with rollback).** Production behaviour is unchanged: every sensitive operation stays
behind a closed capability; nothing about public information changes except that the minors' notice now links to it.

## 1. Requirement map

| Requirement | Built | Where |
|---|---|---|
| Verification method (evidence review off-platform, no document stored) | administrator records the FACTS of the examined evidence | §3 — `guardianship.js` `adminVerify`, `verificationFacts`; `/admin/representants-legaux` |
| States declared / under review / verified / refused / expired / contested (+ revoked, ended, ended at majority) | `lifecycleOf` over the stored status and the 0069 facts | §3 |
| Separated parents / joint authority (each holder independent; conflicts held) | `minorHolds`, `isEffective` | §4 |
| Age thresholds verified on official sources | `MAJORITY_AGE`, `DIGITAL_CONSENT_AGE_FR`, `MINOR_LEGAL_REFERENCES`, `consentRequirement`, `jointConsentOutcome` | §2 |
| What a verified guardian may see / do (by purpose; never health / vault) | `GUARDIAN_PURPOSES`, `NEVER_PURPOSES`, `guardianView` (capability `citizen.guardian_access`, not openable) | §5 |
| Revocation, contest, expiry, majority transition | `revokeGuardianship`, `contestAsMinor`, `adminContest/Reinstate/Refuse/End`, lazy `settle` | §6 |
| Audit trail | consent ledger (append-only) + AuditLog on the minor's account | §7 |
| Public information for minors without an account | links in the minors' notice; tests that public routes / APIs have no account, capability or age gate | §9 |
| `citizen.minor_accounts` not openable; any new capability closed; truthful « pas encore ouvert » | `citizen.guardian_access` `openable: false`; closed answers | §8 |
| AUD-402 | `whyView` « Membre xxxx » label | §11 |

## 2. Legal sources read in this session (01/12/2026)

| Id | Source | Identifier / URL | In force since | What it says (summary, not a quotation) | Use in code |
|---|---|---|---|---|---|
| LIL-45 | Loi n° 78-17, art. 45 (Légifrance) | LEGIARTI000037823135 — https://www.legifrance.gouv.fr/loda/article_lc/LEGIARTI000037823135 | 01/06/2019 | applying RGPD art. 8.1: for the direct offer of information society services, a minor may consent alone from 15; below 15, processing based on consent is lawful only if consent is given jointly by the minor and the holder(s) of parental authority; information in clear terms for the minor | `DIGITAL_CONSENT_AGE_FR = 15`, `consentRequirement` (CONSENT basis only) |
| CNIL-REC4 | CNIL, recommandation 4 (mineurs en ligne) | https://cnil.fr/fr/recommandation-4-rechercher-le-consentement-dun-parent-pour-les-mineurs-de-moins-de-15-ans | published 09/06/2021 | art. 45 targets consent that is not contractual; one parent's agreement is in principle enough (acte usuel), the other parent may object; neither the parent nor the child overrides the other's refusal | `jointConsentOutcome` |
| CC-414 | Code civil, art. 414 | LEGIARTI000006427400 | 01/01/2009 | majority at 18 accomplished years | `MAJORITY_AGE = 18`, majority transition |
| CC-372-2 | Code civil, art. 372-2 | LEGIARTI000006426534 | 05/03/2002 | towards third parties in good faith, each parent is deemed to act with the other's agreement for a usual act concerning the child's person | `jointConsentOutcome` (one holder suffices in principle) |

**Not verified in this session (marked « non vérifié », to be read and validated before any opening):** RGPD art. 8 text itself (the EUR-Lex page
did not load; art. 45 cites it), C. civ. art. 371-1 (authority until majority or emancipation; association of the child according to age and
maturity), 372 and 373-2 (joint exercise; separation without effect on devolution), 376 ss (délégation), 390 ss (tutelle of a minor), 413-1 ss
(emancipation), CSP L1111-5 (a minor's confidential health care). The code names these only as vocabulary (authority kinds, end reasons); it asserts
no rule from them. Watch item kept: bill « protection des enfants » n° 2841 (adoption not verified).

## 3. Verification method and lifecycle

**Decision.** Same model as P27: the evidence of parental authority / guardianship is examined by a named administrator (session with MFA) **outside
the platform** — original shown, certified copy examined, or confirmation by the court registry. The platform never receives, stores or forwards a
document and no AI reads one. The administrator records only the facts the evidence confirms, in the columns of migration 0069:
`authorityKind` (AUTORITE_PARENTALE, TUTELLE_MINEUR, DELEGATION_AUTORITE_PARENTALE), `exercise` (JOINT, SOLE; a tutelle is SOLE), `evidenceKind`
(closed list, consistent with the authority: acte de naissance / livret de famille / décision JAF → autorité parentale; décision de tutelle → tutelle;
jugement de délégation → délégation), `verificationMethod` (a method the DPO policy allows), `majorityOn` (read on the evidence), `validUntil` (an
earlier end set by the decision; default the eve of `majorityOn`), plus a 10–500 character note that goes to the AuditLog only. The majority date
never goes to the audit trail. The guardian gives a short **reference** (8 characters of the link id) to the person who examines the evidence; the
administrator's queue shows ids, references, dates, codes — never a name, an e-mail or an account id.

Fail-closed rules: while the DPO has not configured `ADA_AGE_POLICY_JSON.guardianVerification.strongMethods`, every verification answers
POLICY_PENDING (unchanged C05 rule); without migration 0069 every B12 write answers VERIFICATION_NOT_INSTALLED; the older « method only » entry point
(`recordStrongVerification`) now requires the same facts; a VERIFIED_STRONG row without facts (pre-0069) counts as EXPIRED (no effect).

Lifecycle seen by people (`lifecycleOf`, on the Paris calendar day):

| B12 state | Stored status | Effect |
|---|---|---|
| DECLARED | DECLARED, EMAIL_VERIFIED | none |
| UNDER_REVIEW | STRONGER_VERIFICATION_REQUIRED | none |
| VERIFIED | VERIFIED_STRONG with facts, today ≤ validUntil, today < majorityOn | the granted purposes, if not held (§4) |
| REFUSED | REFUSED (administrator) | none, terminal |
| CONTESTED | CONTESTED (the minor, or the administrator on information received outside) | none until reviewed |
| EXPIRED | EXPIRED (persisted lazily when validUntil passed) | none, terminal (renewal = new declaration) |
| ENDED_MAJORITY | ENDED + endReason MAJORITY (persisted lazily on majorityOn) | none, terminal |
| ENDED | ENDED + EMANCIPATION / AUTHORITY_WITHDRAWN / DECISION_CHANGED / DECEASED / CONTEST_UPHELD / OTHER | none, terminal |
| REVOKED | REVOKED (either person, any time — unchanged C05) | none, terminal |

Every write is conditional on the status read (`UPDATE … WHERE status IN (…)`): a concurrent change answers INVALID_STATE and records nothing.

## 4. Separated parents and joint authority

Each holder has **their own link and their own review**; nothing is merged or inferred from another link (secrecy matrix §2). `minorHolds` computes,
over all live links of one minor, the conflicts that a human must settle — the platform never chooses between holders:

- `CONTESTED` — a contested link;
- `AUTHORITY_CONFLICT` — a verified SOLE authority next to any other live link, or two verified links of different authority kinds: **both** are held;
- `SEPARATED_PARENTS_PENDING` — two holders, one not verified yet (informative; an unverified link has no effect anyway).

Two holders of a joint authority, each verified, are both effective. A held link has no effect (`isEffective` false, the age gate ignores it). The
minor sees the hold codes on her links; a guardian only learns « attend l'examen d'une personne habilitée » — never that another holder exists. The
administrator's queue lists held links with `otherLiveLinks` and resolves them with `end` / `refuse` / `contest` / `reinstate` (the remaining link becomes
effective by itself once the conflict is gone). The M01 relations view (`relations.js detectHolds`) now takes the codes from the guardian service and
labels a guardian link « vérifié » only when it is effective.

## 5. What a verified guardian may see or do

By purpose only (`GUARDIAN_PURPOSES`, chosen by the DPO policy `scopes`, closed vocabulary): `ACCOUNT_STATUS` (the link's state and end, whether
minors' accounts are open), `RDV_READ` (the minor's appointments: date, state, structure name — never a note, a reason, the beneficiary label, a message
or a document), `CONSENT_CO_SIGN` (the joint-consent rule of §2, implemented as pure logic only; nothing to co-sign exists while minors' accounts are
closed). **Never**, whatever a policy says (`NEVER_PURPOSES`, dropped by `allowedPurposes`): health, Mon Coffre, messages, sensitive Parcours steps,
documents, the account's security, export, deletion, delegations — each needs its own gate. The view (`GET /api/citizen/guardians?view=<id>`) answers
404 for any link that is not the caller's as guardian (no oracle), 409 without content for a link that is not effective, and writes an AuditLog row
`GUARDIAN_VIEWED` on the minor's account. The age gate (`citizen-account.js ageGate`) counts only an effective link.

## 6. Revocation, contest, expiry, majority transition

- Revocation: unchanged C05 (either person, any time, terminal).
- Contest: the minor (`action: 'contest'`, « ce n'est pas / plus mon représentant légal ») — every effect stops at once, the link stays for review;
  the administrator can also contest on information received outside the platform (e.g. the other parent). Review: `reinstate` (back to VERIFIED if
  verified and still within its dates, otherwise back to the review queue), `refuse`, `end`.
- Expiry: `validUntil` passed → no effect immediately (computed), persisted as EXPIRED at the next reading with a ledger row.
- Majority: from `majorityOn` (C. civ. art. 414) the link has no effect, is persisted once as ENDED / MAJORITY (ledger `GUARDIAN_LINK_ENDED:MAJORITY`,
  AuditLog `GUARDIAN_LINK_ENDED_MAJORITY`), scopes cleared; the person sees « Vous avez 18 ans : … vous gérez seul·e votre compte » and can update her
  self-declared age band. Nothing else is changed in her account; the former guardian loses every view at once. No cron is needed (lazy settlement on
  every read of the link; the computed state already denies everything in between).

## 7. Audit trail

Consent ledger (`ConsentLog`, append-only, `guardian_involved`): every transition (`GUARDIAN_LINK_*`, `…VERIFIED_STRONG:<method>`, `…CONTESTED`,
`…REFUSED`, `…REINSTATED:<state>`, `…ENDED:<reason>`, `…EXPIRED`). AuditLog, entity = the minor's account: `guardian.verification_recorded` (authority,
exercise, evidence kind, method, validUntil, purposes, note — no majority date), `guardian.verification_refused`, `guardian.link_contested`,
`guardian.link_reinstated`, `guardian.link_ended`, `GUARDIAN_LINK_CONTESTED_BY_MINOR`, `GUARDIAN_LINK_ENDED_MAJORITY`, `GUARDIAN_VIEWED`.

## 8. Gating

| Capability | New? | Where | Production |
|---|---|---|---|
| `citizen.guardians` | existing | `citizen/guardians`, `admin/guardianships` (MFA admin) | closed (out of the AIPD) |
| `citizen.guardian_access` | **new**, `openable: false` | checked inside `GET citizen/guardians?view=` | **never opens by a switch**: 503 CAPABILITY_NOT_OPEN « La consultation par un représentant légal n'est pas encore ouverte… elle attend une validation juridique » |
| `citizen.minor_accounts` | existing, `openable: false` | `declare` refused MINOR_ACCOUNTS_CLOSED | unchanged |

The LAB (enforcement off) runs everything. Integration-tested with enforcement on: the view stays closed even when listed in
`ADA_CAPABILITIES_OPEN`, no new link can be declared, the public API answers 200 without a session.

## 9. Public information for minors

The closure of minors' accounts is not a ban on information. The public pages (`/aides`, `/besoins`, `/outils`, `/structures`, `/recherche`,
`/glossaire`, `/questions-frequentes`) are plain routes without an account guard; the public APIs (`aides`, `structures`, `demarches`, `search`, `guides`,
`tools`, `dispositifs`) are outside the capability map and never read the age policy (unit-tested). The sign-up notice for people under 18 now links
four of them (« Accessible sans compte, à tout âge »), next to the existing emergency numbers (119…). The age policy keeps
`publicInformation: 'ALL_AGES'`.

## 10. Migration 0069 (additive)

`drizzle/0069_r12_minor_guardian_verification.sql` (journal idx 69, « when » 1795110000000): ten nullable columns on `GuardianRelationship`, three CHECKs
(vocabularies; a verification carries all its facts and `validUntil < majorityOn`; `endedAt` ⇔ `endReason`), two indexes (`minorId`, `guardianId`).
No backfill, no rewrite, no existing constraint changed (the status column has no CHECK since 0011, so the new values need none). Not declared in
`src/db/schema.ts` (like 0068): reached by raw SQL behind `guardianFactsInstalled`; snapshot 0069 = snapshot 0068 with a new id. Rollback
`drizzle/rollback/0069_down.sql` (idempotent; run before 0068_down) is refused while a link carries recorded facts or a B12 state; the migration tests
that roll the chain back now start with it. Production application = owner package (memory rule: prod migration only with owner OK + backup).

## 11. AUD-402

`whyView` (`api/_services/rdv-allocation.js`) labelled a member without a display name with their e-mail (visible to coordinators). Now « Membre
xxxx » as AUD-116. Regression test `tests/integration/r11d-allocation-db.test.js` (« AUD-402 »), shown to fail on the previous code. Commit 7d7703eb.
Not changed (outside AUD-402): `fairnessView` keeps the e-mail fallback for the structure administrator only (AUD-123 decision).

## 12. Tests

- Unit `tests/unit/r12-b12-minors.test.js` (24): legal references, thresholds, joint consent, lifecycle, holds, scope limits, administrator facts,
  verification lifecycle, separated parents, contest / reinstate / refuse, revocation and expiry, majority transition, cross-family attempts, gating,
  public information, migration files, fail-closed without 0069.
- Unit updated: `c05-guardianship` (facts required, purposes), `c05-guardian-links-ui` (+2), `r46-finish-guardians-admin` (+1, facts form, review form),
  migration pins (`r43-booking-units`, `r44-migrate-guard`, `r12-x04-b17`), `r45-capability-gates` (registry-only capability),
  `pkg1-read-path-coverage` (guardianship.js reads only `Structure.nom` of the minor's own appointments: reviewed, not public). The new `compte`
  keys sit before the pinned Mon Parcours block (G14 / TG convention).
- Integration (real PostgreSQL): `r12-b12-minors-db` (7, real API entry), `r12-migration-0069-db` (5, throwaway database), `c05-guardianship-db`,
  `r46-citizen-db`, the rollback chains of the migration tests (0050 … 0068).

## 13. Owner / legal decisions needed BEFORE opening anything (G-MINORS)

Nothing below is decided by this code. Until each item is validated by a named qualified reviewer (DPO / lawyer) and the owner, the three gates stay
closed (`citizen.guardians` closed, `citizen.guardian_access` and `citizen.minor_accounts` not openable without a code change).

| # | Decision | Who | Why it blocks |
|---|---|---|---|
| L1 | Which evidence proves parental authority / tutelle / délégation, and whether an off-platform examination by an ADA administrator (or a partner professional) is an acceptable method; then the DPO sets `ADA_AGE_POLICY_JSON.guardianVerification.strongMethods` | DPO + lawyer | without it no link can be verified (POLICY_PENDING) |
| L2 | Legal basis (RGPD art. 6) of guardian links and of a minor's account data; art. 9 status; AIPD extension for minors (condition C-PER) | DPO | processing outside the AIPD |
| L3 | Purposes a verified guardian may see (`ACCOUNT_STATUS`, `RDV_READ`) — proportionality for 15–17 year olds, association of the child (C. civ. 371-1, non vérifié), confidential care of minors (CSP L1111-5, non vérifié): RDV_READ may need to exclude sensitive services | lawyer + DPO | `citizen.guardian_access` stays not openable |
| L4 | Applying the 15-year rule (loi 78-17 art. 45, vérifié): the platform collects only an age band; collect a birth year (minimisation) or treat every minor as under 15 (joint consent) | DPO + owner | `consentRequirement` answers UNKNOWN_AGE |
| L5 | Joint authority: is one holder's agreement enough for each purpose (CNIL rec. 4, C. civ. 372-2 — vérifiés), is opening a minor's account an « acte usuel » | lawyer | `CONSENT_CO_SIGN` not wired |
| L6 | The human procedure for conflicts between holders (who decides, deadline, what each parent is told) | owner + lawyer | held links stay without effect |
| L7 | Emancipation (C. civ. 413-1 ss, non vérifié): an end reason exists; can an emancipated minor open her own account | lawyer + owner | age policy |
| L8 | Majority: what the former guardian is told (nothing today), retention of data created during minority | DPO | — |
| L9 | Retention of REFUSED / ENDED / EXPIRED links (only REVOKED, 30 days, decided 24/11/2026): until decided they are **kept**, never purged by an invented rule | owner + DPO | retention register |
| L10 | Child protection stays outside ADA (CASF L226-2-2, vérifié 01/12 in the secrecy matrix): confirm the 119 / CRIP Collectivité européenne d'Alsace contact shown | owner | publication of the contact |
| L11 | Production application of migration 0069 (owner package with backup) | owner | — |
| L12 | Veille: bill « protection des enfants » n° 2841 (adoption non vérifiée) — re-read before any opening touching minors | lawyer | — |

## 14. Türkçe özet

B12 (reşit olmayanlar ve yasal temsilci doğrulaması) LAB'da tamamlandı ve test edildi; Production davranışı değişmedi. Doğrulama P27 modelinde:
yetkili bir yönetici (MFA) ebeveyn yetkisi / vesayet belgesini **platform dışında** inceler, hiçbir belge yüklenmez veya saklanmaz; yalnızca doğrulanan
olgular (yetki türü, ortak / tek başına kullanım, belge türü, yöntem, 18 yaş tarihi, varsa daha erken bitiş) migration 0069 sütunlarına yazılır (ek
sütunlar, geri alma dosyası var). Durumlar: beyan, incelemede, doğrulandı, reddedildi, süresi doldu, itiraz edildi, geri çekildi, sona erdi (18 yaş veya
diğer neden). Ayrı yaşayan ebeveynler: her biri ayrı doğrulanır; tek başına yetki + başka bağlantı veya itiraz durumunda iki bağlantı da askıya alınır,
kararı her zaman bir insan verir. Doğrulanmış temsilci yalnızca amaçla sınırlı bilgiyi görür (hesap durumu, randevular); sağlık, Mon Coffre, mesajlar,
güvenlik asla. 18 yaşında bağlantı kendiliğinden biter ve kişi hesabını tek başına yönetir. Görüntüleme yeteneği (`citizen.guardian_access`) ve
reşit olmayan hesapları (`citizen.minor_accounts`) kod değişikliği olmadan açılamaz. Kamuya açık bilgiler (yardımlar, ihtiyaçlar, araçlar, rehber)
her yaşta hesap olmadan erişilebilir kalır. Yasal yaşlar resmî kaynaklardan okundu (18: Code civil 414; 15: loi 78-17 md. 45; CNIL tavsiye 4; C. civ.
372-2); okunamayanlar « doğrulanmadı » olarak işaretlendi. Açılıştan önce hukuki onay gereken 12 madde §13'te (yöntem, hukuki dayanak / AIPD, görülecek
bilgiler, 15 yaş kuralı, ortak yetki, çatışma prosedürü, ergin kılınma, saklama süreleri, 0069'un Production'a uygulanması…). AUD-402 düzeltildi:
randevu « neden bu profesyonel » panelinde e-posta yerine « Membre xxxx » gösterilir.
