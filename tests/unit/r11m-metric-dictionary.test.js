/**
 * R11-M — the versioned metric dictionary (data/reference/metrics.v1.json) and its validator (api/lib/metric-dictionary.js). D1-§9-02, D1-§9-08,
 * D1-§9-10, D1-§9-11, D2-§6-04, D3-§13-01, D3-§17-01.
 */
import { describe, expect, it } from 'vitest';
import { definitionsOf, metricDef, metricDictionary, validateMetricDictionary } from '../../api/lib/metric-dictionary.js';
import { METRICS as OBS } from '../../api/lib/observatory-metrics.js';

const clone = () => JSON.parse(JSON.stringify(metricDictionary()));

describe('R11-M metric dictionary', () => {
  it('the shipped dictionary is valid and mirrors every observatory metric with the same status', () => {
    const d = metricDictionary();
    expect(validateMetricDictionary(d)).toEqual([]);
    expect(d.schema).toBe('ada.metric-dictionary/1');
    for (const o of OBS) expect(d.metrics.find((m) => m.observatoryId === o.id)?.status).toBe(o.status);
  });

  it('every metric carries the fields directive 01 §9 requires', () => {
    for (const m of metricDictionary().metrics) {
      for (const f of ['id', 'version', 'definition', 'unit', 'numerator', 'cohort', 'period', 'dedup', 'exclusions', 'unknownHandling', 'disclosure', 'owner']) expect(m, `${m.id} ${f}`).toHaveProperty(f);
      expect(['CASE', 'CASELOAD', 'STRUCTURE', 'TERRITORY', 'PLATFORM']).toContain(m.disclosure.level);   // R12 (B17): PLATFORM = the ADA administration's own figures
    }
  });

  it('separate dimensions exist and are never merged into one « success »: closure, referral, delivery, application, official response, receipt, goal', () => {
    const ids = metricDictionary().metrics.map((m) => m.id);
    for (const id of ['out.episodes_closed', 'ref.out.accepted', 'out.service_delivered', 'out.applications', 'out.official_responses', 'out.citizen_receipt', 'out.goal_achievement_professional', 'out.goal_achievement_citizen']) expect(ids).toContain(id);
    expect(ids.some((id) => /success|resolved|helped/i.test(id))).toBe(false);
    expect(metricDictionary().nonEquivalence.length).toBeGreaterThanOrEqual(6);
  });

  it('the person’s answers always publish respondents and eligible apart, from 5 respondents', () => {
    for (const id of ['out.citizen_receipt', 'out.citizen_feedback', 'out.goal_achievement_citizen']) {
      const m = metricDef(id);
      expect(m.respondentsSeparate).toBe(true);
      expect(m.disclosure.minRespondents).toBeGreaterThanOrEqual(5);
    }
  });

  it('territory: new measures are DEFINED_NOT_PUBLISHED, never a count of people, never below 5', () => {
    const terr = metricDictionary().metrics.filter((m) => m.id.startsWith('terr.'));
    expect(terr.length).toBe(4);
    for (const m of terr) { expect(m.status).toBe('DEFINED_NOT_PUBLISHED'); expect(m.unit).not.toBe('PEOPLE'); expect(m.disclosure.minCell).toBeGreaterThanOrEqual(5); }
  });

  it('the validator refuses every broken rule', () => {
    const cases = [
      [(d) => { delete d.metrics[0].dedup; }, /missing dedup/],
      [(d) => { d.metrics.push({ ...d.metrics[0] }); }, /duplicate id/],
      [(d) => { d.metrics.find((m) => m.id === 'ops.tasks_open').status = 'PUBLISHED'; }, /internal metric cannot be PUBLISHED/],
      [(d) => { d.metrics.find((m) => m.id === 'terr.referrals_accepted').unit = 'PEOPLE'; }, /no cross-organisation count of people/],
      [(d) => { d.metrics.find((m) => m.id === 'terr.referrals_accepted').status = 'PUBLISHED'; }, /PUBLISHED only through a PUBLISHED observatory metric/],
      [(d) => { delete d.metrics.find((m) => m.id === 'out.citizen_receipt').respondentsSeparate; }, /respondents and eligible apart/],
      [(d) => { d.metrics.find((m) => m.id === 'ref.reply_hours').disclosure.distributionMin = { median: 2, p90: 3 }; }, /distribution needs/],
      [(d) => { d.metrics = d.metrics.filter((m) => m.observatoryId !== 'referral_sent'); }, /referral_sent is not in the dictionary/],
      [(d) => { d.metrics.find((m) => m.id === 'out.service_delivered').definition = 'Services delivered thanks to ADA'; }, /causal/],
      [(d) => { d.metrics.find((m) => m.id === 'ops.tasks_open').unit = 'WIDGETS'; }, /not a declared unit/],
      [(d) => { d.rules.smallCell = 3; }, /smallCell/],
    ];
    for (const [mutate, re] of cases) { const d = clone(); mutate(d); expect(validateMetricDictionary(d).join('\n'), String(re)).toMatch(re); }
  });

  it('an unknown metric id is refused (a computation never runs for an undefined metric); definitions carry no data', () => {
    expect(() => metricDef('ops.productivity_score')).toThrow(/no definition/);
    const d = definitionsOf(['ops.active_accompaniments']);
    expect(Object.keys(d['ops.active_accompaniments']).sort()).toEqual(['definition', 'denominator', 'isNot', 'label', 'level', 'period', 'unit', 'unknownHandling', 'version']);
  });
});
