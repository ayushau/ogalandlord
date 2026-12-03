import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';

export type SupportedLanguage = 'en' | 'pcm' | 'yo' | 'ig' | 'ha';
export type TextScaleMode = 'standard' | 'large';

export const LANGUAGE_OPTIONS: Array<{
  code: SupportedLanguage;
  label: string;
  nativeLabel: string;
  shortCode: string;
}> = [
  { code: 'en', label: 'English (Default)', nativeLabel: 'English', shortCode: 'EN' },
  { code: 'pcm', label: 'Nigerian Pidgin', nativeLabel: 'Naija Pidgin', shortCode: 'PCM' },
  { code: 'yo', label: 'Yoruba', nativeLabel: 'Yorùbá', shortCode: 'YO' },
  { code: 'ig', label: 'Igbo', nativeLabel: 'Ásụ̀sụ́ Ìgbò', shortCode: 'IG' },
  { code: 'ha', label: 'Hausa', nativeLabel: 'Harshen Hausa', shortCode: 'HA' },
];

const LANG_STORAGE_KEY = 'ogl_mobile_pref_lang_v2';
const SCALE_STORAGE_KEY = 'ogl_mobile_pref_scale_v2';

export const TRANSLATIONS: Record<SupportedLanguage, Record<string, string>> = {
  en: {
    welcomeBack: 'Welcome back',
    signInSubtitle: 'Sign in with your email address or phone number',
    signInBtn: 'Sign In Safely',
    createAccount: 'Create Account',
    signInTab: 'Sign In',
    whoAreYou: 'Who are you registering as?',
    tapOneCard: 'Tap one picture card below to continue:',
    roleLandlordTitle: 'Landlord / Property Manager',
    roleLandlordSub: 'Manage houses, apartments, agreements & rent records',
    roleTenantTitle: 'Existing Tenant (100% Free)',
    roleTenantSub: 'My landlord gave me an invitation code or apartment',
    roleSeekerTitle: 'Prospective Tenant / House Seeker',
    roleSeekerSub: 'Search verified rentals & check fair rent with AI',
    voiceCta: 'Tap Mic to Speak or Ask',
    voiceSubLandlord: 'Say "Who has not paid rent?" or "Show vacant apartments"',
    voiceSubTenant: 'Say "When is my rent due?" or "I want to report a leaking roof"',
    quickActions: 'What would you like to do?',
    rentOutApt: 'Rent Out Apartment',
    addProperty: 'Add Property',
    viewTenants: 'View Tenants',
    viewArrears: 'Outstanding Rent',
    viewMaintenance: 'Maintenance',
    sendAnnouncement: 'Send Notice',
    reportProblem: 'Report a Problem',
    rentAndReceipts: 'Rent & Receipts',
    messageLandlord: 'Message Landlord',
    myAgreement: 'My Agreement',
    directSettlementRule:
      'Rent, service charges, deposits & utility bills are paid directly between tenant and landlord — never collected in-app.',
    navHome: 'Home',
    navProperties: 'Properties',
    navTenants: 'Tenants',
    navPayments: 'Payments',
    navMore: 'More',
    navMyRent: 'My Rent',
    navMyHome: 'My Home',
    navHelp: 'Help',
    navAiSearch: 'AI Search',
    navRentals: 'Rentals',
    navFairRent: 'Fair Rent',
    listenAloud: 'Listen',
    stopListening: 'Stop',
  },
  pcm: {
    welcomeBack: 'Welcome back',
    signInSubtitle: 'Enter your email or phone number make you enter inside',
    signInBtn: 'Enter Safely',
    createAccount: 'Open New Account',
    signInTab: 'Sign In',
    whoAreYou: 'Which one you be?',
    tapOneCard: 'Press one picture card for bottom make we continue:',
    roleLandlordTitle: 'Landlord / Property Manager',
    roleLandlordSub: 'Manage your houses, flats, agreements & rent record',
    roleTenantTitle: 'Existing Tenant (100% Free)',
    roleTenantSub: 'My landlord give me invite code for my flat',
    roleSeekerTitle: 'House Seeker (Dey Find House)',
    roleSeekerSub: 'Find verified house & check if rent fair with AI',
    voiceCta: 'Press Mic Talk Wetin You Want',
    voiceSubLandlord: 'Talk "Who never pay rent?" or "Show empty flats"',
    voiceSubTenant: 'Talk "When my rent go due?" or "Roof dey leak"',
    quickActions: 'Wetin you wan do today?',
    rentOutApt: 'Rent Out Flat',
    addProperty: 'Add Property',
    viewTenants: 'See Tenants',
    viewArrears: 'Unpaid Rent',
    viewMaintenance: 'Fix & Repairs',
    sendAnnouncement: 'Send Notice',
    reportProblem: 'Report Spoil Thing',
    rentAndReceipts: 'Rent & Receipts',
    messageLandlord: 'Message Landlord',
    myAgreement: 'House Agreement',
    directSettlementRule:
      'Na direct to your landlord you go pay rent & bills — Oga-Landlord no dey collect rent money.',
    navHome: 'Home',
    navProperties: 'Houses',
    navTenants: 'Tenants',
    navPayments: 'Payments',
    navMore: 'More',
    navMyRent: 'My Rent',
    navMyHome: 'My Home',
    navHelp: 'Help',
    navAiSearch: 'AI Search',
    navRentals: 'Rentals',
    navFairRent: 'Fair Rent',
    listenAloud: 'Hear Am',
    stopListening: 'Stop',
  },
  yo: {
    welcomeBack: 'Ẹ káàbọ̀ padà',
    signInSubtitle: 'Wọlé pẹ̀lú ímeèlì tàbí nọ́ńbà fóònù rẹ',
    signInBtn: 'Wọlé Ní Ààbò',
    createAccount: 'Ṣí Àkáùntì Tuntun',
    signInTab: 'Wọlé',
    whoAreYou: 'Ta ni ẹ jẹ́?',
    tapOneCard: 'Ẹ tẹ ọ̀kan lára àwọn káàdì ìsàlẹ̀ yìí:',
    roleLandlordTitle: 'Onílé / Alábòójútó Ilé',
    roleLandlordSub: 'Ṣàkóso àwọn ilé, iyàrá, àdéhùn àti ìwé owó ilé',
    roleTenantTitle: 'Ayálégbé (Ọ̀fẹ́ Pátápátá)',
    roleTenantSub: 'Onílé mi fún mi ní kóòdù ìkésíni',
    roleSeekerTitle: 'Ẹni Tó Ń Wá Ilé Hayà',
    roleSeekerSub: 'Wá ilé gidi kí o sì ṣàyẹ̀wò iye owó ilé pẹ̀lú AI',
    voiceCta: 'Tẹ Maíkù láti Sọ̀rọ̀',
    voiceSubLandlord: 'Bíi "Ta ni kò tíì sanwó ilé?" tàbí "Fi ilé òfo hàn"',
    voiceSubTenant: 'Bíi "Ìgbà wo ni owó ilé mi máa pé?"',
    quickActions: 'Kí ni ẹ fẹ́ ṣe lónìí?',
    rentOutApt: 'Yá Ilé Fúnni',
    addProperty: 'Fi Ilé Kún Un',
    viewTenants: 'Àwọn Ayálégbé',
    viewArrears: 'Owó Ilé Tí Kù',
    viewMaintenance: 'Àtúnṣe Ilé',
    sendAnnouncement: 'Fi Ìfitónilétí Ránṣẹ́',
    reportProblem: 'Fi Ìbàjẹ́ Hàn',
    rentAndReceipts: 'Owó Ilé & Rìsíìtì',
    messageLandlord: 'Bá Onílé Sọ̀rọ̀',
    myAgreement: 'Ìwé Àdéhùn Mi',
    directSettlementRule:
      'Ọwọ́ onílé àti ayálégbé ni a ti ń san owó ilé ní tààrà — a kì í gba owó ilé lórí ìkànnì yìí.',
    navHome: 'Ojúlé',
    navProperties: 'Àwọn Ilé',
    navTenants: 'Ayálégbé',
    navPayments: 'Ìsanwó',
    navMore: 'Òmíràn',
    navMyRent: 'Owó Ilé',
    navMyHome: 'Ilé Mi',
    navHelp: 'Ìrànlọ́wọ́',
    navAiSearch: 'AI Wá Ilé',
    navRentals: 'Ilé Hayà',
    navFairRent: 'Ṣàyẹ̀wò Owó',
    listenAloud: 'Gbọ́ Ọ',
    stopListening: 'Dúró',
  },
  ig: {
    welcomeBack: 'Nnọọ ọzọ',
    signInSubtitle: 'Jiri email ma ọ bụ akara ekwentị gị banye',
    signInBtn: 'Banye n’Ụzọ Dị Nchebe',
    createAccount: 'Mepee Akaụntụ Ọhụrụ',
    signInTab: 'Banye',
    whoAreYou: 'Ònye ka ị bụ?',
    tapOneCard: 'Pịa otu kaadị dị n’okpuru ka ị gaa n’ihu:',
    roleLandlordTitle: 'Onye Nwe Ụlọ / Onye Nlekọta',
    roleLandlordSub: 'Jikwaa ụlọ, akwụkwọ nkwekọrịta na ndekọ ụgwọ ụlọ',
    roleTenantTitle: 'Onye Bi n’Ụlọ (Ọ Bụ n’Efu)',
    roleTenantSub: 'Onye nwe ụlọ nyere m koodu ịbanye',
    roleSeekerTitle: 'Onye Na-achọ Ụlọ',
    roleSeekerSub: 'Chọọ ezigbo ụlọ ma lelee ọnụahịa ụlọ site na AI',
    voiceCta: 'Pịa Igwe Okwu Kwuo Ihe Ị Chọrọ',
    voiceSubLandlord: 'Dịka "Ònye akwụbeghị ụgwọ ụlọ?"',
    voiceSubTenant: 'Dịka "Ole mgbe ụgwọ ụlọ m ruru?"',
    quickActions: 'Gịnị ka ị chọrọ ime taa?',
    rentOutApt: 'Tinye Onye Bi n’Ụlọ',
    addProperty: 'Tinye Ụlọ Ọhụrụ',
    viewTenants: 'Ndị Bi n’Ụlọ',
    viewArrears: 'Ụgwọ Fọdụrụ',
    viewMaintenance: 'Ndozi Ụlọ',
    sendAnnouncement: 'Zipụ Ọkwa',
    reportProblem: 'Kọọ Ihe Mebiri',
    rentAndReceipts: 'Ụgwọ & Rịsịịtị',
    messageLandlord: 'agwa Onye Nwe Ụlọ',
    myAgreement: 'Akwụkwọ Nkwekọrịta',
    directSettlementRule:
      'A na-akwụ ụgwọ ụlọ na ụgwọ ọrụ ozugbo n’aka onye nwe ụlọ — Oga-Landlord anaghị anakọta ụgwọ ụlọ.',
    navHome: 'Ụlọ',
    navProperties: 'Ụlọ M',
    navTenants: 'Ndị Bi',
    navPayments: 'Ụgwọ',
    navMore: 'Ọzọ',
    navMyRent: 'Ụgwọ M',
    navMyHome: 'Ebe Obibi',
    navHelp: 'Enyemaka',
    navAiSearch: 'AI Chọọ',
    navRentals: 'Ụlọ Dị',
    navFairRent: 'Ọnụahịa',
    listenAloud: 'Gee Ntị',
    stopListening: 'Kwụsị',
  },
  ha: {
    welcomeBack: 'Barka da dawowa',
    signInSubtitle: 'Shiga da adireshin imel ko lambar wayarka',
    signInBtn: 'Shiga Cikin Aminci',
    createAccount: 'Buɗe Sabon Asusu',
    signInTab: 'Shiga',
    whoAreYou: 'A matsayin wa kake rajista?',
    tapOneCard: 'Danna ɗaya daga cikin katunan ƙasa don ci gaba:',
    roleLandlordTitle: 'Mai Gida / Manajan Kadara',
    roleLandlordSub: 'Kula da gidaje, ɗakuna, yarjejeniya da bayanan haya',
    roleTenantTitle: 'Mai Haya na Yanzu (Kyauta 100%)',
    roleTenantSub: 'Mai gidana ya ba ni lambar gayyata',
    roleSeekerTitle: 'Mai Neman Gidan Haya',
    roleSeekerSub: 'Nemo ingantattun gidaje kuma duba farashin haya da AI',
    voiceCta: 'Danna Maik don Magana ko Tambaya',
    voiceSubLandlord: 'Misali: "Wa bai biya haya ba?" ko "Nuna ɗakuna marasa kowa"',
    voiceSubTenant: 'Misali: "Yaushe hayana zai cika?" ko "Rufin gida yana yoyo"',
    quickActions: 'Me kake so ka yi yau?',
    rentOutApt: 'Ba da Hayar Đaki',
    addProperty: 'Ƙara Sabon Gida',
    viewTenants: 'Duba Masu Haya',
    viewArrears: 'Bashin Haya',
    viewMaintenance: 'Gyaran Gida',
    sendAnnouncement: 'Aika Sanarwa',
    reportProblem: 'Kai Rahoton Matsala',
    rentAndReceipts: 'Haya & Rasiti',
    messageLandlord: 'Yi Magana da Mai Gida',
    myAgreement: 'Takardar Yarjejeniya',
    directSettlementRule:
      'Ana biyan kuɗin haya da sauran kuɗaɗe kai tsaye tsakanin mai haya da mai gida — ba a karɓar haya a wannan manhaja.',
    navHome: 'Gida',
    navProperties: 'Gidaje',
    navTenants: 'Masu Haya',
    navPayments: 'Kuɗi',
    navMore: 'Ƙari',
    navMyRent: 'Hayana',
    navMyHome: 'Đakina',
    navHelp: 'Taimako',
    navAiSearch: 'AI Nema',
    navRentals: 'Gidaje',
    navFairRent: 'Farashi',
    listenAloud: 'Saurara',
    stopListening: 'Tsaya',
  },
};

interface PreferencesContextValue {
  language: SupportedLanguage;
  setLanguage: (lang: SupportedLanguage) => Promise<void>;
  textScale: TextScaleMode;
  setTextScale: (mode: TextScaleMode) => Promise<void>;
  fs: (baseSize: number) => number;
  t: (key: string) => string;
}

const PreferencesContext = createContext<PreferencesContextValue>({
  language: 'en',
  setLanguage: async () => {},
  textScale: 'standard',
  setTextScale: async () => {},
  fs: (s) => s,
  t: (k) => TRANSLATIONS.en[k] || k,
});

export const PreferencesProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [language, setLangState] = useState<SupportedLanguage>('en');
  const [textScale, setScaleState] = useState<TextScaleMode>('standard');

  useEffect(() => {
    (async () => {
      try {
        const [savedLang, savedScale] = await Promise.all([
          AsyncStorage.getItem(LANG_STORAGE_KEY),
          AsyncStorage.getItem(SCALE_STORAGE_KEY),
        ]);
        if (savedLang && savedLang in TRANSLATIONS) {
          setLangState(savedLang as SupportedLanguage);
        }
        if (savedScale === 'large' || savedScale === 'standard') {
          setScaleState(savedScale);
        }
      } catch {
        // Keep safe defaults (English + Standard)
      }
    })();
  }, []);

  const setLanguage = async (lang: SupportedLanguage) => {
    setLangState(lang);
    try {
      await AsyncStorage.setItem(LANG_STORAGE_KEY, lang);
    } catch {}
  };

  const setTextScale = async (mode: TextScaleMode) => {
    setScaleState(mode);
    try {
      await AsyncStorage.setItem(SCALE_STORAGE_KEY, mode);
    } catch {}
  };

  const value = useMemo<PreferencesContextValue>(() => {
    const scaleFn = (baseSize: number) => {
      if (textScale !== 'large') return baseSize;
      const mult = baseSize >= 18 ? 1.02 : baseSize >= 15 ? 1.05 : 1.08;
      return Math.round(baseSize * mult * 10) / 10;
    };
    return {
      language,
      setLanguage,
      textScale,
      setTextScale,
      fs: scaleFn,
      t: (key: string) => TRANSLATIONS[language]?.[key] || TRANSLATIONS.en[key] || key,
    };
  }, [language, textScale]);

  return React.createElement(PreferencesContext.Provider, { value }, children);
};

export function usePreferences(): PreferencesContextValue {
  return useContext(PreferencesContext);
}
