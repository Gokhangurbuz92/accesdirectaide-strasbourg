import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Info, MapPin } from 'lucide-react';

import SEO from '@/components/SEO';
import PostalCodeLookup from '@/components/territory/PostalCodeLookup';
import { useLanguage, useT } from '@/i18n';
import serviceTerritory from '../../data/geography/service-territory.v1.json';

/**
 * PKG-11 / P28 · P07 — the territorial entry point: the communes the local catalogue serves, as INSEE lists them for the Eurométropole de Strasbourg
 * (data/geography/service-territory.v1.json, derived from the official reference without editing a value). The list says where it comes from and that it
 * still awaits a person's validation; each commune opens the directory filtered on the structures LOCATED there (a location, never a claim that they serve
 * the person). Outside these communes the assistant says it has no verified local information. R7: the directory of places itself covers the whole
 * Bas-Rhin (D-5 v2 growth from the Annuaire and FINESS, territory = département 67) — the page says so (territory.places-scope).
 * PKG-11 / E05: a separate picker opens the directory on the places that SERVE a commune (reviewed service area, `serves=` INSEE code).
 * R32: the interface strings follow the interface language; the commune names (official, French) are marked as French.
 */
const communes = /** @type {[string, string][]} */ (serviceTerritory.communes);
const validated = serviceTerritory.validation?.status === 'VALIDATED';
// B8: the founder approved the perimeter and the list matched the official EPCI composition — said as such, never as « vérifiée par une personne »
const scopeApproved = serviceTerritory.validation?.status === 'SCOPE_APPROVED';

export default function TerritoireCouvert() {
  const { t } = useT('home');
  const { isSource } = useLanguage();
  const fr = isSource ? {} : { lang: 'fr', dir: 'ltr' };
  const navigate = useNavigate();
  const [serves, setServes] = useState('');
  const count = communes.length;
  const territory = serviceTerritory.libelle;
  return (
    <div className="container mx-auto max-w-3xl space-y-6 px-4 py-8">
      <SEO
        title={t('home:territory.seo-title', 'Territoire couvert — AccesDirectAide')}
        description={t('home:territory.seo-description', { count, territory, defaultValue_one: 'Les {{count}} communes de l\'{{territory}} couvertes par AccesDirectAide.', defaultValue_other: 'Les {{count}} communes de l\'{{territory}} couvertes par AccesDirectAide.' })}
      />
      <h1 className="text-3xl font-bold text-slate-900">{t('home:territory.title', 'Territoire couvert')}</h1>
      <p className="text-lg text-slate-800">
        {t('home:territory.intro', { count, territory, defaultValue_one: 'AccesDirectAide présente pour l\'instant des informations locales pour les {{count}} communes de l\'{{territory}}. Pour une autre commune, renseignez-vous auprès de votre mairie ou de votre CCAS.', defaultValue_other: 'AccesDirectAide présente pour l\'instant des informations locales pour les {{count}} communes de l\'{{territory}}. Pour une autre commune, renseignez-vous auprès de votre mairie ou de votre CCAS.' })}
      </p>
      <p className="text-slate-800" data-testid="territoire-places-scope">
        {t('home:territory.places-scope', 'L’annuaire des lieux d’accueil couvre tout le Bas-Rhin, à partir des registres officiels (Annuaire de l’administration, FINESS). Les aides locales, l’assistant et le calcul indicatif concernent les communes listées ci-dessous.')}
      </p>

      <section aria-labelledby="territoire-source" className="rounded-lg border border-slate-300 bg-slate-50 p-4 text-slate-900" data-testid="territoire-source">
        <h2 id="territoire-source" className="mb-2 flex items-center gap-2 text-base font-semibold">
          <Info className="h-5 w-5" aria-hidden="true" /> {t('home:territory.source.title', 'D\'où vient cette liste ?')}
        </h2>
        <p>
          {t('home:territory.source.text', 'Liste établie à partir des données publiées par l\'Insee (Code officiel géographique et composition des intercommunalités au 1er janvier {{year}}).', { year: serviceTerritory.derivedFrom.cogVersion })}
        </p>
        <p className="mt-2 font-medium" data-testid="territoire-validation">
          {validated ? t('home:territory.validated', 'Cette liste a été vérifiée par une personne.') : scopeApproved ? t('home:territory.scope-approved', 'Cette liste reprend la composition officielle de l\'Eurométropole (comparée le 30/11/2026 aux données de l\'État) ; le périmètre a été approuvé par le responsable du service.') : t('home:territory.not-validated', 'Cette liste n\'a pas encore été vérifiée par une personne de l\'équipe.')}
        </p>
      </section>

      {/* R46 / P07: postal code → commune(s), QPV of the commune (official La Poste and ANCT references) */}
      <PostalCodeLookup />

      <section aria-labelledby="territoire-communes">
        <h2 id="territoire-communes" className="mb-3 text-xl font-semibold text-slate-900">{t('home:territory.communes', 'Les communes')}</h2>
        <ul className="grid gap-2 sm:grid-cols-2" data-testid="territoire-communes">
          {communes.map(([code, nom]) => (
            <li key={code}>
              <Link
                to={`/structures?city=${encodeURIComponent(nom)}`}
                className="flex min-h-11 items-center gap-2 rounded-md border border-slate-300 bg-white px-3 py-2 text-slate-900 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700"
                data-commune={code}
              >
                <MapPin className="h-4 w-4 shrink-0 text-teal-700" aria-hidden="true" />
                <span {...fr}>{nom}</span>
                <span className="sr-only">{t('home:territory.commune-link', ' : structures situées dans cette commune')}</span>
              </Link>
            </li>
          ))}
        </ul>
        <p className="mt-3 text-sm text-slate-700">
          {t('home:territory.communes-note', 'Le nom de la commune ouvre l\'annuaire des structures situées dans la commune. Être situé dans une commune ne veut pas dire servir toutes ses habitantes et tous ses habitants : vérifiez auprès de la structure.')}
        </p>
      </section>

      {/* PKG-11 / E05, A-3: the places recorded for a commune code. For imported records the code is the commune where the place is located; a declared
          service area only exists after a reviewed Espace Structure proposal — so the wording promises neither a verified area nor that the place serves the person */}
      <section aria-labelledby="territoire-serves-title" className="rounded-lg border border-slate-300 bg-white p-4" data-testid="territoire-serves">
        <h2 id="territoire-serves-title" className="mb-2 text-xl font-semibold text-slate-900">{t('home:territory.serves.title', 'Lieux enregistrés pour une commune')}</h2>
        <p className="mb-3 text-sm text-slate-700">
          {t('home:territory.serves.text', 'Montre les lieux situés dans la commune et ceux dont la structure a déclaré y intervenir. Pour la plupart des fiches, la seule information connue est la commune où le lieu est situé : vérifiez auprès de la structure qu\'elle peut vous recevoir.')}
        </p>
        <form
          className="flex flex-col gap-2 sm:flex-row sm:items-end"
          onSubmit={(e) => { e.preventDefault(); if (serves) navigate(`/structures?serves=${encodeURIComponent(serves)}`); }}
        >
          <div className="flex-1">
            <label htmlFor="territoire-serves-commune" className="mb-1 block text-sm font-medium text-slate-900">{t('home:territory.serves.label', 'Commune')}</label>
            <select id="territoire-serves-commune" className="min-h-11 w-full rounded-md border border-slate-300 bg-white px-3 text-slate-900" value={serves} onChange={(e) => setServes(e.target.value)} required>
              <option value="">{t('home:territory.serves.choose', 'Choisissez une commune')}</option>
              {communes.map(([code, nom]) => <option key={code} value={code} {...fr}>{nom}</option>)}
            </select>
          </div>
          <button type="submit" className="min-h-11 rounded-md bg-teal-800 px-4 font-medium text-white hover:bg-teal-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700 focus-visible:ring-offset-2">
            {t('home:territory.serves.submit', 'Voir les lieux enregistrés pour cette commune')}
          </button>
        </form>
      </section>
    </div>
  );
}
