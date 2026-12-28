// Button words for the Bear's own settings-layer step (the third rung of the decline ladder).
// autoconsent already classifies reject / accept / settings buttons in ~21 languages; these lists
// cover what it does not: the "save my choices" button inside a settings layer, and labels of
// toggles that must stay on, and bare "Manage" buttons it misses. Rule packs can extend every list (pack.wordLists), keyed by language.

export const DEFAULT_WORDS = {
  // Buttons that store the current toggle state.
  save: {
    en: ['save', 'save settings', 'save preferences', 'save my preferences', 'save choices', 'save my choices', 'save and close',
      'save & close', 'save and exit', 'save & exit', 'confirm', 'confirm choices', 'confirm my choices', 'confirm selection',
      'confirm my selection', 'submit', 'submit preferences', 'apply', 'done', 'allow selection', 'accept selection',
      'accept selected', 'allow selected', 'use selected', 'update preferences', 'update settings', 'ok'],
    de: ['speichern', 'einstellungen speichern', 'auswahl speichern', 'auswahl bestätigen', 'auswahl erlauben', 'auswahl akzeptieren', 'bestätigen', 'übernehmen'],
    fr: ['enregistrer', 'enregistrer mes choix', 'enregistrer les paramètres', 'sauvegarder', 'confirmer', 'confirmer mes choix', 'valider', 'valider mes choix', 'accepter la sélection'],
    es: ['guardar', 'guardar preferencias', 'guardar configuración', 'guardar y salir', 'confirmar', 'confirmar selección', 'confirmar mis preferencias', 'aceptar selección', 'permitir selección'],
    it: ['salva', 'salva preferenze', 'salva le preferenze', 'salva impostazioni', 'conferma', 'conferma le scelte', 'conferma selezione', 'accetta selezionati'],
    nl: ['opslaan', 'voorkeuren opslaan', 'instellingen opslaan', 'keuze opslaan', 'bevestigen', 'bevestig keuze', 'selectie toestaan'],
    pt: ['guardar', 'salvar', 'guardar preferências', 'salvar preferências', 'confirmar', 'confirmar escolhas', 'permitir seleção'],
    pl: ['zapisz', 'zapisz ustawienia', 'zapisz wybór', 'potwierdź', 'potwierdź wybór', 'zezwól na wybór'],
    sv: ['spara', 'spara inställningar', 'spara val', 'bekräfta', 'bekräfta val', 'tillåt urval'],
    da: ['gem', 'gem indstillinger', 'gem valg', 'bekræft', 'bekræft valg', 'tillad valgte'],
    ar: ['حفظ', 'حفظ التفضيلات', 'حفظ تفضيلاتي', 'حفظ الإعدادات', 'حفظ الاختيارات', 'حفظ اختياراتي', 'حفظ وإغلاق', 'تأكيد', 'تأكيد الاختيار', 'تأكيد الاختيارات', 'تأكيد اختياراتي'],
  },
  // "Only necessary" buttons that autoconsent's classifier misses (it reads some as "other").
  // Matched exactly, and only on a consent popup, as the Bear's own reject step.
  reject: {
    en: ['accept only necessary', 'accept necessary only', 'accept only essential', 'accept essential only', 'only necessary',
      'necessary only', 'essential only', 'only essential', 'use necessary cookies only', 'only necessary cookies', 'necessary cookies only',
      'allow only necessary', 'allow necessary only', 'continue with necessary', 'continue with necessary cookies'],
    de: ['nur das notwendige akzeptieren', 'nur notwendiges akzeptieren', 'nur das nötigste akzeptieren', 'nur notwendige', 'nur das notwendige',
      'nur notwendige cookies', 'nur essenzielle akzeptieren', 'nur essenzielle', 'nur erforderliche akzeptieren', 'nur erforderliche',
      'nur notwendige zulassen', 'nur notwendige erlauben', 'nur technisch notwendige', 'nur technisch notwendige cookies', 'weiter mit notwendigen'],
    fr: ['accepter uniquement les nécessaires', 'uniquement les nécessaires', 'uniquement les cookies nécessaires', 'nécessaires uniquement',
      'accepter seulement les nécessaires', 'continuer avec les cookies nécessaires'],
    es: ['aceptar solo las necesarias', 'solo necesarias', 'solo las necesarias', 'aceptar solo necesarias', 'solo cookies necesarias'],
    it: ['accetta solo necessari', 'solo necessari', 'accetta solo i necessari', 'solo cookie necessari'],
    nl: ['alleen noodzakelijke', 'alleen noodzakelijke accepteren', 'alleen noodzakelijke cookies', 'alleen essentiële'],
    ar: ['الضرورية فقط', 'ملفات تعريف الارتباط الضرورية فقط', 'قبول الضرورية فقط', 'السماح بالضرورية فقط', 'الأساسية فقط', 'قبول الأساسية فقط'],
  },
  // Bare "open the settings" buttons that autoconsent's classifier reads as "other" (publicnectar.co.uk:
  // "Manage" next to "Accept all"). Matched exactly, and only on a consent popup, for the settings-layer step.
  settings: {
    en: ['manage', 'manage choices', 'manage my choices', 'manage consent', 'manage my consent', 'options', 'cookie options',
      'privacy options', 'choose', 'change', 'change settings', 'adjust', 'adjust settings', 'set preferences'],
    de: ['verwalten', 'cookies verwalten', 'auswahl verwalten', 'optionen', 'ändern'],
    fr: ['gérer', 'gérer mes choix', 'gérer les choix', 'gérer les cookies', 'gérer mes préférences', 'options', 'choisir'],
    es: ['gestionar', 'administrar', 'opciones', 'elegir'],
    it: ['gestisci', 'gestisci preferenze', 'gestisci le preferenze', 'gestisci cookie', 'personalizza', 'opzioni', 'scegli'],
    nl: ['beheren', 'voorkeuren beheren', 'cookies beheren', 'opties', 'kiezen'],
    pt: ['gerir', 'gerenciar', 'opções', 'escolher'],
    ar: ['تخصيص', 'تخصيص الإعدادات', 'تخصيص الاختيارات', 'إدارة', 'إدارة التفضيلات', 'إدارة الإعدادات', 'إدارة ملفات تعريف الارتباط', 'إدارة ملفات الارتباط', 'التفضيلات', 'الإعدادات', 'خيارات', 'إعدادات ملفات تعريف الارتباط', 'إعدادات ملفات الارتباط'],
  },
  // Toggle labels that mean "required": the Bear leaves these alone.
  required: {
    en: ['strictly necessary', 'necessary', 'essential', 'required', 'always active', 'always on', 'technical', 'functional cookies are required'],
    de: ['notwendig', 'erforderlich', 'essenziell', 'essentiell', 'immer aktiv'],
    fr: ['nécessaires', 'strictement nécessaires', 'essentiels', 'toujours actif'],
    es: ['necesarias', 'estrictamente necesarias', 'esenciales', 'siempre activo'],
    it: ['necessari', 'strettamente necessari', 'essenziali', 'sempre attivo'],
    nl: ['noodzakelijk', 'strikt noodzakelijk', 'essentieel', 'altijd actief'],
    ar: ['ضرورية', 'الضرورية', 'ضروري', 'أساسية', 'الأساسية', 'مطلوبة', 'مفعلة دائما', 'نشطة دائما'],
  },
  // Text that is never clicked, whatever else it matches.
  never: {
    en: ['accept all', 'allow all', 'agree to all', 'accept', 'agree', 'allow', 'i agree', 'got it', 'accept cookies', 'allow cookies', 'enable all', 'select all', 'turn on all'],
    de: ['alle akzeptieren', 'alle zulassen', 'alle erlauben', 'akzeptieren', 'zustimmen', 'alle auswählen'],
    fr: ['tout accepter', 'accepter tout', 'accepter', "j'accepte", 'autoriser tout', 'tout autoriser', 'tout sélectionner'],
    es: ['aceptar todo', 'aceptar todas', 'aceptar', 'acepto', 'permitir todo', 'permitir todas', 'seleccionar todo'],
    it: ['accetta tutto', 'accetta tutti', 'accetta', 'accetto', 'consenti tutto', 'seleziona tutto'],
    nl: ['alles accepteren', 'alle accepteren', 'accepteren', 'akkoord', 'alles toestaan', 'alles selecteren'],
    ar: ['قبول الكل', 'قبول الجميع', 'قبول', 'أقبل', 'أوافق', 'موافق', 'موافقة', 'السماح', 'السماح للكل', 'السماح بالكل', 'قبول ملفات تعريف الارتباط', 'قبول ملفات الارتباط', 'قبول ملفات الإرتباط', 'قبول جميع ملفات تعريف الارتباط'],
  },
};

/** Lower-case, NFKC, collapse whitespace, strip punctuation and emoji at the edges. */
export function normalizeText(text, locale) {
  let s = String(text || '').normalize('NFKC');
  try {
    s = s.toLocaleLowerCase(locale || undefined);
  } catch {
    s = s.toLowerCase();
  }
  return s
    .replace(/[​-‍﻿]/g, '')
    .replace(/\s+/g, ' ')
    .replace(/^[\s\p{P}\p{S}]+|[\s\p{P}\p{S}]+$/gu, '')
    .trim();
}

/** Merge pack word lists over the defaults. */
export function mergeWords(extra) {
  const out = {};
  for (const kind of Object.keys(DEFAULT_WORDS)) {
    out[kind] = {};
    for (const [lang, list] of Object.entries(DEFAULT_WORDS[kind])) out[kind][lang] = [...list];
  }
  if (extra && typeof extra === 'object') {
    for (const [kind, byLang] of Object.entries(extra)) {
      if (!out[kind] || !byLang || typeof byLang !== 'object') continue;
      for (const [lang, list] of Object.entries(byLang)) {
        if (!Array.isArray(list)) continue;
        out[kind][lang] = [...(out[kind][lang] || []), ...list.filter((w) => typeof w === 'string')];
      }
    }
  }
  return out;
}

/** All words of a kind, the page's language first. */
function wordsFor(words, kind, lang) {
  const byLang = words[kind] || {};
  const primary = lang && byLang[lang] ? byLang[lang] : [];
  const rest = Object.entries(byLang).filter(([l]) => l !== lang).flatMap(([, list]) => list);
  return [...primary, ...rest].map((w) => normalizeText(w));
}

/** Exact match after normalising (button labels are short; substring matching is too loose). */
export function matchesExact(text, words, kind, lang) {
  const t = normalizeText(text, lang);
  return !!t && wordsFor(words, kind, lang).includes(t);
}

/** Whole-word containment, for longer toggle labels ("Strictly necessary cookies"). */
export function containsWord(text, words, kind, lang) {
  const t = ` ${normalizeText(text, lang)} `;
  return wordsFor(words, kind, lang).some((w) => w && t.includes(` ${w} `));
}
