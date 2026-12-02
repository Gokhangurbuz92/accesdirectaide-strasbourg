/**
 * Owner rule 02/12/2026 (after CR-01 C1, 01/12/2026): « Remove every remaining professional-email fallback used as a display name. »
 * A member of a structure is named by their display name, else « Membre » and the last four characters of the account id — never by the login
 * e-mail (lists, selects, toasts, screen-reader text, attestations, public profiles).
 *  - the two helpers: api/_utils/member-label.js (server, with the SQL twins) and src/lib/memberLabel.js (client);
 *  - a repository guard over src/ and api/: the e-mail fallback shapes below fail unless the line is in ALLOWED with its reason (a stale entry fails too).
 */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { MEMBER_LABEL_SQL, NEUTRAL_MEMBER_LABEL_SQL, memberDisplayLabel, neutralMemberLabel } from '../../api/_utils/member-label.js';
import { memberInitial, memberLabel } from '../../src/lib/memberLabel.js';
import { NEUTRAL_MEMBER_LABEL_SQL as FROM_ALLOCATION } from '../../api/_services/rdv-allocation.js';

describe('server helper (api/_utils/member-label.js)', () => {
  it('display name first (trimmed, at most 80 characters), else « Membre » + the last four characters of the id; any e-mail is ignored', () => {
    expect(memberDisplayLabel({ id: 'pu_abcdef12', displayName: '  Awa Diallo ', email: 'awa@example.test' })).toBe('Awa Diallo');
    expect(memberDisplayLabel({ id: 'pu_abcdef12', displayName: '   ', email: 'awa@example.test' })).toBe('Membre ef12');
    expect(memberDisplayLabel({ id: 'pu_abcdef12', displayName: null })).toBe('Membre ef12');
    expect(memberDisplayLabel({ id: 'pu_abcdef12', displayName: 'x'.repeat(120) })).toHaveLength(80);
    expect(memberDisplayLabel(null)).toBe('Membre ');
    expect(neutralMemberLabel(12345)).toBe('Membre 2345');
  });
  it('the SQL twins: neutral label = right(u.id, 4); the member label = trimmed display name of p, else the neutral label; one definition, re-exported', () => {
    const text = (q) => q.queryChunks.map((c) => (Array.isArray(c?.value) ? c.value.join('') : c?.queryChunks ? text(c) : '')).join('');
    expect(text(NEUTRAL_MEMBER_LABEL_SQL)).toBe("'Membre ' || right(u.id, 4)");
    expect(text(MEMBER_LABEL_SQL)).toBe(`coalesce(nullif(btrim(p."displayName"), ''), 'Membre ' || right(u.id, 4))`);
    expect(FROM_ALLOCATION).toBe(NEUTRAL_MEMBER_LABEL_SQL);
  });
});

describe('client helper (src/lib/memberLabel.js)', () => {
  const tEn = (_k, _d, v) => `Member ${v.ref}`;
  it('display name, else a server label without « @ », else the neutral label (translated when t is given); never the e-mail', () => {
    expect(memberLabel({ id: 'u-1234', displayName: 'Léa Martin', email: 'lea@example.test' })).toBe('Léa Martin');
    expect(memberLabel({ id: 'u-1234', label: 'Membre 1234', email: 'lea@example.test' })).toBe('Membre 1234');
    expect(memberLabel({ id: 'u-1234', label: 'lea@example.test' }), 'an e-mail in `label` is refused').toBe('Membre 1234');
    expect(memberLabel({ id: 'u-1234', email: 'lea@example.test' })).toBe('Membre 1234');
    expect(memberLabel({ id: 'u-1234', email: 'lea@example.test' }, tEn)).toBe('Member 1234');
    expect(memberLabel(null)).toBe('Membre ');
  });
  it('the avatar initial comes from the label, never from the e-mail', () => {
    expect(memberInitial({ id: 'u-1234', displayName: 'élodie', email: 'zed@example.test' })).toBe('É');
    expect(memberInitial({ id: 'u-1234', email: 'zed@example.test' })).toBe('M');
  });
});

// ── repository guard ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
const files = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
  const p = path.join(dir, e.name);
  if (e.isDirectory()) return e.name === 'node_modules' || e.name === 'locales' ? [] : files(p);
  return /\.(jsx?|tsx?|mjs)$/.test(e.name) && !/\.(test|spec|stories)\./.test(e.name) ? [p] : [];
});
const SCOPE = [...files('src'), ...files('api')].sort();

/** the e-mail-as-name shapes */
const PATTERNS = {
  display_fallback: /\b(?:displayName|label|name)\b[^\n]{0,40}?(?:\|\||\?\?)\s*[\w?.]*\bemail\b/,      // m.displayName || m.email
  local_part: /\bemail\??\.split\(\s*['"]@['"]\s*\)\s*\[\s*0\s*\]/,                                     // user.email.split('@')[0]
  label_from_email: /\b(?:label|who|name|author|title)\s*:\s*[^,}\n'"`]*\b[\w?]+\??\.email\b/,          // label: … r.email / { who: m.email }
  email_interpolation: /\{\s*email:\s*[\w?.]*\b(?:u|m|member|user|x|assignee|confirm\w*)\??\.email\s*\}/, // t('…{{email}}', { email: u.email })
  jsx_email_text: /(?:>|\(|—|·)\s*\{\s*\w+(?:\??\.\w+)*\??\.email\s*\}/,                                  // <option>{m.email}</option>  (.jsx only)
};

/** lines where an e-mail is shown ON PURPOSE: file + a fragment of the line + why */
const ALLOWED = [
  { file: 'src/pages/pro/Team.jsx', near: "t('pro:team.login_address', 'Adresse de connexion :')} <span dir=\"ltr\">{u.email}</span>", why: 'the administrator\'s account management: the sign-in address, explicitly labelled « Adresse de connexion », next to the member label' },
  { file: 'src/pages/pro/Team.jsx', near: '{inv.email}</p>', why: 'a pending invitation has no member yet: its address is the invitation itself' },
  { file: 'src/pages/admin/Organizations.jsx', near: "'adresse de connexion :')} <span dir=\"ltr\" className=\"break-all\">{m.email}</span>", why: 'platform team account administration (erasure request, self-registration check): the sign-in address, explicitly labelled, after the member label' },
  { file: 'src/pages/pro/RegisterPro.jsx', near: '{invitation?.email}</span>', why: 'the invited person sees the address of their own invitation (own account)' },
  { file: 'src/pages/pro/ProLayout.jsx', near: '{user?.email}</p>', why: 'the signed-in professional\'s own account menu' },
  { file: 'src/pages/pro/Dashboard.jsx', near: "'Bienvenue, {{email}}', { email: user?.email }", why: 'greets the signed-in professional with their own account address (own account, never another member)' },
  { file: 'src/pages/pro/Directory.jsx', near: "'E-mail de la structure')}", why: 'a structure\'s public contact address, not a member' },
  { file: 'src/pages/pro/AuditLog.jsx', near: '<> · {entry.details.email}</>', why: 'audit detail (the address an invitation was sent to), not a member label' },
  { file: 'src/pages/admin/AdminParametres.jsx', near: '<td>{a.email}</td>', why: 'platform administrator accounts (ADA staff), not members of a structure' },
  { file: 'src/pages/admin/ModerationAdmin.jsx', near: '{s.name} ({s.email})', why: 'platform moderation staff accounts, not members of a structure' },
  { file: 'src/pages/admin/k5/Institutions.jsx', near: '— {a.email} —', why: 'institution accounts administered by the platform team (the organisation name leads), not members of a structure' },
  { file: 'src/pages/AuthRdvAccess.jsx', near: '{fieldErrors.email}</p>', why: 'a form error message keyed « email », not an address' },
  { file: 'api/_handlers/auth/forgot-password.js', near: "user.email.split('@')[0]", why: 'citizen account (not a professional): greeting in the mail sent to the person\'s own address' },
  { file: 'api/_handlers/auth/resend-verification.js', near: "user.email.split('@')[0]", why: 'citizen account (not a professional): greeting in the mail sent to the person\'s own address' },
  { file: 'api/_handlers/auth/signup.js', near: "email.split('@')[0]", why: 'citizen account (not a professional): greeting in the mail sent to the person\'s own address' },
];

describe('no professional e-mail used as a display name (src/ and api/)', () => {
  const hits = [];
  for (const file of SCOPE) {
    fs.readFileSync(file, 'utf8').split('\n').forEach((line, i) => {
      for (const [kind, re] of Object.entries(PATTERNS)) {
        if (kind === 'jsx_email_text' && !file.endsWith('.jsx')) continue;
        if (re.test(line)) hits.push({ file, line: i + 1, kind, text: line.trim() });
      }
    });
  }
  const allowedBy = (h) => ALLOWED.find((a) => a.file === h.file && h.text.includes(a.near));

  it('scans the whole tree', () => {
    expect(SCOPE.length).toBeGreaterThan(400);
    expect(SCOPE).toContain('src/pages/pro/Team.jsx'); expect(SCOPE).toContain('api/_handlers/pro/rdv-hours.js');
  });
  it('every e-mail-as-name shape is in ALLOWED with its reason', () => {
    expect(hits.filter((h) => !allowedBy(h)).map((h) => `${h.file}:${h.line} [${h.kind}] ${h.text.slice(0, 140)}`)).toEqual([]);
  });
  it('no stale ALLOWED entry', () => {
    expect(ALLOWED.filter((a) => !hits.some((h) => allowedBy(h) === a)).map((a) => `${a.file}: ${a.near}`)).toEqual([]);
    for (const a of ALLOWED) expect(a.why.length, a.file).toBeGreaterThan(20);
  });
  it('the detector catches the shapes it was written for', () => {
    const samples = [
      ['display_fallback', 'const who = m.displayName || m.email;'],
      ['display_fallback', "label: (names.get(r.id) || '').trim() || r.email"],
      ['local_part', "const proName = user.email ? user.email.split('@')[0] : 'Agent ADA';"],
      ['label_from_email', "t('x', 'Reçoit : {{who}}', { who: m.email })"],
      ['email_interpolation', "t('pro:team.role_of', 'Rôle de {{email}}', { email: u.email })"],
      ['jsx_email_text', '{members.map((m) => <option key={m.id} value={m.id}>{m.email}</option>)}'],
    ];
    for (const [kind, text] of samples) expect(PATTERNS[kind].test(text), `${kind}: ${text}`).toBe(true);
    expect(PATTERNS.jsx_email_text.test('<input value={form.email} />')).toBe(false);
  });
  it('member-list APIs that only need a label no longer send the login e-mail', () => {
    const read = (f) => fs.readFileSync(f, 'utf8');
    expect(read('api/_services/pro-cases.js')).not.toMatch(/members\.map\(\(m\) => \(\{ id: m\.id, email/);
    expect(read('api/_services/casework-intake.js')).not.toMatch(/SELECT id, email FROM "ProUser"/);
    expect(read('api/_handlers/pro/timeoff.js')).not.toMatch(/memberEmail|\{ id, email \}/);
    expect(read('api/_handlers/pro/rdv-settings.js')).not.toMatch(/email: String\(m\.email\)/);
    expect(read('api/_handlers/pro/profile.js')).not.toMatch(/email: m\.email/);
    expect(read('api/_services/pro-public-profile.js')).not.toMatch(/email: u\.email/);
    expect(read('api/_services/pro-org.js')).not.toMatch(/m\.email/);
    expect(read('api/_handlers/pro/attestation-data.js')).toContain('professionalSignatureName(userId, structureId)');
  });
});
