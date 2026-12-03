// @ts-check
/**
 * R12 SEL2 (AIPD P8-SEL § 14, residual risk 1; owner « approuvé avec réserves », 02/12/2026) — does a short working name designate a PERSON?
 *
 * Used by the server on the working name of an unprotected selection (contexts A RESOURCE and B INDIVIDUAL: api/_services/orientation-basket.js checkLabel →
 * LABEL_PERSON) and by the ADA Pro screen as an early hint. Deterministic (no model, no network), on the text alone. Five rules:
 *   CIVILITY    a civility followed by a name or an initial: « Mme X », « M. Dupont », « madame dupont », « Dr Martin » (an article after the civility — « Mme la
 *               directrice », « Monsieur le maire » — is a role, not a person, and is let through);
 *   RELATION    a relationship word + de / d’ / du + a name, an initial, a civility or a first name: « fils de Mme K. », « mère de Fatima », « épouse de M. D. »;
 *   FIRST_NAME  a common first name (FIRST_NAMES: French and the main languages of the people met in Strasbourg; case and accents ignored), unless it follows
 *               a place or institution word (« Collège Marie Curie », « Fondation Abbé Pierre », « rue Jean Jaurès ») or is part of a hyphenated place
 *               (« Saint-Vincent-de-Paul »); a hyphenated compound counts only when every part is a first name (« Jean-Pierre »);
 *   CUE_NAME    a family / dossier cue (famille, dossier, chez) followed by a capitalised word that is not an ordinary word of the domain (« Famille Dupont »,
 *               « dossier Kowalski ») or by an upper-case surname with two vowels or more (« Dossier DUPONT »; « Dossier CAF » is an acronym);
 *   INITIAL     a cue (pour, famille, dossier, chez) followed by a single capital letter (« pour K. », « famille B »).
 * What it is NOT: a guarantee. A surname alone (« Préparation Kowalski »), a rare first name, a nickname or an indirect description (« la dame du 3e ») are
 * not recognised; the screen also asks, in the approved warning, not to write any of this.
 * The result names the rule only, never the matched text (nothing of the label is ever logged or echoed).
 */

/** the first names, folded (lower case, no accents); common French words, places and institutions are deliberately absent (rose, claire, france, noël…) */
export const FIRST_NAMES = new Set(`
jean marie pierre michel philippe alain nathalie isabelle sylvie catherine francoise christine monique nicolas christophe patrick daniel sandrine stephane
laurent david eric frederic julien sebastien olivier thomas alexandre maxime antoine julie sophie valerie celine aurelie emilie laura camille lea manon chloe
emma louise alice lina anna mila lucas hugo gabriel louis arthur jules raphael leo adam nathan paul ethan noah theo tom sacha mathis enzo clement quentin
kevin jeremy romain mathieu guillaume vincent benoit cedric fabrice franck gerard bernard andre jacques rene roger robert claude jeanne simone jacqueline
denise yvette suzanne madeleine odette colette josiane chantal martine brigitte danielle dominique josette ginette therese helene anne agnes beatrice
caroline delphine elodie estelle florence laetitia marion melanie nadine pascale sabine severine stephanie veronique virginie sarah lucie ines jessica
amandine audrey charlotte pauline mathilde clara juliette margaux oceane morgane justine elise eva zoe nina lola adele gaspard victor martin baptiste simon
pascal didier thierry gilles herve yves serge joel marc luc jerome yannick hugues xavier fabien florian jonathan anthony mickael damien ludovic loic gregory
arnaud aurelien benjamin dylan alexis adrien axel bastien corentin gaelle anais alexandra sandra karine corinne carole nicole annie evelyne francois joseph
marcel henri georges lucien maurice raymond fernand albert emile marguerite germaine yvonne paulette lucienne marcelle renee huguette jeannine micheline
emmanuel emmanuelle sylvain cyril cyrille gael yann bruno patrice alice elisabeth elizabeth marianne laure sylviane christiane josephine mireille
mohamed mohammed mohammad muhammad mehmet ahmed ahmet ahmad youssef yusuf youcef fatima fatma fatoumata fatouma khadija khadidja aicha aisha ayse aysel
malika rachid rachida said saida samira nadia karima leila leyla yasmina yasmine amina aminata hassan hasan hamid mustapha mustafa moustapha abdel
abdelkader abdellah abdallah abdoulaye omar oumar mehdi bilal ilyes ilyas rayan nassim sofiane soufiane walid nabil kamel farid djamel salima houria
zohra souad naima hafida latifa zineb meriem imane sabrina nawel sonia hakim redouane adel yacine hamza ayoub anas zakaria ismail younes idris
mahmoud khaled hussein huseyin fatemeh zahra maryam mariam reza ali hamed karim farah sami samir nour amal salma hanane hind houda jamila khalid
lahcen brahim ibrahim ibrahima moussa mamadou ousmane aissatou mariama awa kadiatou boubacar sekou seydou amadou bintou issa adama cheikh modou
mamadou oumou ramata assa djeneba fanta binta sira souleymane lamine alassane thierno saliou
emine zeynep elif merve esra busra hatice hulya sevgi ozlem gulsen murat omer osman ismail recep kemal huseyin yilmaz emre burak serkan volkan
hakan erkan cem baris tuncay gokhan cengiz orhan selim berk kaan deniz ebru sibel songul
oleksandr olexandr olena iryna irina natalia nataliia tetiana tatiana andrii andriy serhii sergiy sergei sergey dmytro dmitri oksana yulia yuliia
svitlana mykola volodymyr vladimir viktor viktoriia viktoria igor olga anastasia kateryna ekaterina yevhen yevgeniy bohdan taras halyna galina lyudmila
ludmila ivan ivanna petro maksym mykhailo mikhail vasyl vasyli ruslan artem denys vitalii vitaliy larysa nadiia liudmyla oleh oleg yaroslav
arben besnik dritan edona mirela blerim valbona drita fatmir genta lindita shqipe
ramzan khava aslan magomed zelimkhan aminat madina ruslana
ana maria mariana ioana elena andreea alexandru ionut florin mihai gheorghe vasile constantin nicoleta daniela gabriela
rojin dilan berivan baran azad zana rojda delal
mia noa lyna noam liam timeo nolan lenny marius malo sasha
`.split(/\s+/).filter(Boolean));

/** words that make a following first name part of a place or an institution name (folded) */
const PLACE_BEFORE = new Set(['saint', 'sainte', 'st', 'ste', 'abbe', 'pere', 'soeur', 'rue', 'avenue', 'av', 'boulevard', 'bd', 'place', 'quai', 'allee', 'impasse',
  'chemin', 'route', 'square', 'cours', 'college', 'lycee', 'ecole', 'groupe', 'scolaire', 'institut', 'fondation', 'hopital', 'clinique', 'centre', 'espace', 'maison',
  'residence', 'cite', 'foyer', 'association', 'salle', 'stade', 'gymnase', 'parc', 'pont', 'mediatheque', 'bibliotheque', 'eglise', 'paroisse', 'notre', 'dame']);
/** articles and prepositions: after a civility they introduce a role (« Mme la directrice »), never a person */
const ARTICLES = new Set(['le', 'la', 'les', 'l', 'de', 'du', 'des', 'd', 'et', 'ou', 'a', 'au', 'aux', 'en', 'pour', 'chez', 'sur', 'avec', 'un', 'une']);
/** ordinary capitalised words of the domain that may follow « Dossier » / « Famille » / « chez » (folded) */
const ORDINARY = new Set(`
logement hebergement loyer sante soins handicap autonomie emploi insertion chomage famille enfant enfants parent parents budget credit surendettement
alimentation droits demarches mobilite transport sejour lien social culture loisirs urgence aide aides allocation allocations retraite rentree scolaire
scolarite ecole formation travail energie factures facture impots impot dettes dette garde monoparentale nombreuse recomposee accueil orientation
premier premiere entretien suivi preparation situation dossier demande demandes recours renouvellement ouverture fermeture complet complete incomplet
caf cpam msa ccas cias apl als alf rsa aah prime activite visale garantie fsl siao dalo hlm bailleur proprietaire locataire expulsion impaye impayes
pole france travail mission locale cap jeune jeunes senior seniors etudiant etudiants vacances sorties sport culturel administratif administrative
menage partage partagee a b c d en cours attente termine terminee archive archivee nouveau nouvelle ancien ancienne type modele exemple test general generale
`.split(/\s+/).filter(Boolean));

const CIVILITY_SHORT = /^(?:M\.?|Mr\.?|MM\.?|Mme\.?|Mmes\.?|Mlle\.?|Mlles\.?|Melle\.?|Dr\.?|Pr\.?)$/;
const CIVILITY_ANY_CASE = new Set(['monsieur', 'madame', 'mademoiselle', 'messieurs', 'mesdames', 'docteur', 'mme', 'mmes', 'mlle', 'mlles', 'melle', 'mr', 'm.', 'mme.', 'mlle.']);
const RELATIONS = new Set(['fils', 'fille', 'filles', 'mere', 'pere', 'epouse', 'epoux', 'mari', 'femme', 'frere', 'freres', 'soeur', 'soeurs', 'conjoint', 'conjointe',
  'compagne', 'compagnon', 'concubin', 'concubine', 'enfant', 'enfants', 'bebe', 'neveu', 'niece', 'oncle', 'tante', 'cousin', 'cousine', 'veuve', 'veuf',
  'petit-fils', 'petite-fille', 'petits-enfants', 'grand-mere', 'grand-pere', 'beau-pere', 'belle-mere', 'beau-fils', 'belle-fille', 'beau-frere', 'belle-soeur',
  'maman', 'papa']);
const CUES = new Set(['famille', 'dossier', 'chez']);
const INITIAL_CUES = new Set(['pour', 'famille', 'dossier', 'chez']);

/** lower case, no accents, the ligature œ as « oe » @param {string} s */
const fold = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/œ/gi, 'oe').toLowerCase();
/** @param {string} t */
const isInitial = (t) => /^\p{Lu}\.?$/u.test(t);
/** @param {string} t */
const isCapitalised = (t) => /^\p{Lu}[\p{Ll}'’-]+$/u.test(t) && t.length >= 3;
/** acronyms of the domain written in capitals that have two vowels (folded) */
const ACRONYMS = new Set(['urssaf', 'anah', 'ofii', 'ofpra', 'adil', 'udaf', 'unafam', 'apa', 'aeeh', 'aspa', 'aide', 'epide', 'afpa', 'greta', 'cesu', 'samu',
  'caarud', 'csapa', 'mdph', 'cidff', 'adie', 'pmi', 'ase', 'carsat', 'agirc', 'arrco', 'ircantec', 'cnav', 'fiva', 'oqtf', 'ehpad', 'esat', 'aesh', 'ime', 'itep',
  'sessad', 'savs', 'samsah', 'clic', 'paej', 'pij', 'emmaus', 'caritas', 'unicef', 'ufc', 'cimade', 'aides', 'apajh', 'apei', 'adapei', 'arsea', 'aedh', 'acces',
  'europe', 'alsace', 'strasbourg', 'colmar', 'mulhouse', 'cada', 'huda', 'prahda', 'auda', 'adoma', 'ofce', 'insee', 'icade', 'eurometropole', 'oppelia',
  'etat', 'region', 'commune', 'ville', 'departement', 'francais', 'anglais', 'arabe', 'turc', 'ukrainien']);

/** an upper-case surname, not an acronym: three letters or more, two vowels or more (DUPONT, KAYA — not CAF or CCAS; the domain acronyms with two vowels are listed) @param {string} t */
const isUpperName = (t) => /^\p{Lu}{3,}$/u.test(t) && (fold(t).match(/[aeiouy]/g) || []).length >= 2 && !ACRONYMS.has(fold(t));
/** the tokens of a text, keeping hyphenated compounds and the dot of an initial / civility @param {string} text */
function tokens(text) {
  return text.replace(/[’']/g, ' ').split(/[\s,;:!?()[\]{}"«»/–—]+/u).map((t) => t.replace(/^[-.]+|-+$/g, '')).filter(Boolean);
}

/** @param {string} raw */
const isCivility = (raw) => CIVILITY_SHORT.test(raw) || CIVILITY_ANY_CASE.has(fold(raw)) || CIVILITY_ANY_CASE.has(`${fold(raw)}.`);

/** @param {string} raw a token @returns {boolean} a first name, or a hyphenated compound of first names only */
function firstName(raw) {
  const f = fold(raw).replace(/\.$/, '');
  if (FIRST_NAMES.has(f)) return true;
  const parts = f.split('-').filter(Boolean);
  return parts.length > 1 && parts.every((p) => FIRST_NAMES.has(p));
}

/**
 * @param {unknown} text a working name
 * @returns {{ rule: 'CIVILITY' | 'RELATION' | 'FIRST_NAME' | 'CUE_NAME' | 'INITIAL' } | null} the rule that recognised a person, or null
 */
export function personReference(text) {
  if (typeof text !== 'string' || !text.trim()) return null;
  const t = tokens(text);
  for (let i = 0; i < t.length; i += 1) {
    const raw = t[i]; const f = fold(raw).replace(/\.$/, ''); const next = t[i + 1]; const prev = i > 0 ? fold(t[i - 1]).replace(/\.$/, '') : '';
    // CIVILITY: « M » / « M. » alone needs a capitalised name or an initial after it (« M2 », « Plan M » are not civilities)
    if (next && isCivility(raw)) {
      const nf = fold(next).replace(/\.$/, '');
      const bareM = /^M\.?$/.test(raw);
      if ((isInitial(next) || !ARTICLES.has(nf)) && /^\p{L}/u.test(next) && (!bareM || isInitial(next) || isCapitalised(next) || /^\p{Lu}{2,}$/u.test(next))) return { rule: 'CIVILITY' };
    }
    // RELATION: « fils de Mme K. », « mère de Fatima », « frère d’Ahmed »
    if (RELATIONS.has(f) && next && ['de', 'du', 'd'].includes(fold(next))) {
      const who = t[i + 2];
      if (who && (isCivility(who) || isInitial(who) || isCapitalised(who) || isUpperName(who) || firstName(who))) {
        if (!ORDINARY.has(fold(who).replace(/\.$/, ''))) return { rule: 'RELATION' };
      }
    }
    // INITIAL: « pour K. », « famille B »
    if (INITIAL_CUES.has(f) && next && isInitial(next) && (next.endsWith('.') || i + 2 >= t.length || CUES.has(f))) return { rule: 'INITIAL' };
    // CUE_NAME: « Famille Dupont », « dossier Kowalski », « Dossier DUPONT »
    if (CUES.has(f) && next) {
      const nf = fold(next).replace(/\.$/, '');
      if (!ORDINARY.has(nf) && !ARTICLES.has(nf) && !PLACE_BEFORE.has(nf) && (isCapitalised(next) || isUpperName(next))) return { rule: 'CUE_NAME' };
    }
    // FIRST_NAME: anywhere, unless part of a place / institution name
    if (firstName(raw) && !PLACE_BEFORE.has(prev) && !/^(saint|sainte|st|ste)-/.test(f)) return { rule: 'FIRST_NAME' };
  }
  return null;
}
