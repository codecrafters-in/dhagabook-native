"use client";
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";

const LANGS = { en: "English", hi: "हिन्दी", gu: "ગુજરાતી", ar: "العربية" } as const;
export type Lang = keyof typeof LANGS;
const RTL: readonly Lang[] = ["ar"];

type Dict = Record<string, string>;
const en: Dict = {
  "nav.home": "Home", "nav.team": "Team", "nav.security": "Security", "nav.settings": "Settings", "nav.products": "Products", "nav.pricelists": "Price lists", "nav.ch": "CH book", "nav.signout": "Sign out",
  "home.welcome": "Welcome", "home.ready": "Your team is ready", "home.invite": "Invite teammates", "home.soon": "Soon",
  "common.save": "Save", "common.add": "Add", "common.archive": "Archive", "common.restore": "Restore", "common.delete": "Delete", "common.name": "Name", "common.showArchived": "Show archived", "common.saved": "Saved",
  "settings.title": "Settings", "settings.company": "Company", "settings.numbering": "Numbering",
  "kind.sizes": "Sizes", "kind.colours": "Colours", "kind.categories": "Categories", "kind.units": "Units", "kind.godowns": "Godowns and shops", "kind.taxes": "Tax rates", "kind.terms": "Payment terms",
  "team.members": "Members", "team.invite": "Invite someone", "team.role": "Role", "team.ch": "CH access", "team.chManager": "CH manager",
  "lang.label": "Language",
};
const hi: Dict = {
  "nav.home": "होम", "nav.team": "टीम", "nav.security": "सुरक्षा", "nav.settings": "सेटिंग्स", "nav.products": "उत्पाद", "nav.pricelists": "मूल्य सूची", "nav.ch": "CH बुक", "nav.signout": "साइन आउट",
  "home.welcome": "स्वागत है", "home.ready": "आपकी टीम तैयार है", "home.invite": "साथियों को बुलाएँ", "home.soon": "जल्द",
  "common.save": "सहेजें", "common.add": "जोड़ें", "common.archive": "संग्रहित करें", "common.restore": "वापस लाएँ", "common.delete": "हटाएँ", "common.name": "नाम", "common.showArchived": "संग्रहित दिखाएँ", "common.saved": "सहेजा गया",
  "settings.title": "सेटिंग्स", "settings.company": "कंपनी", "settings.numbering": "नंबरिंग",
  "kind.sizes": "साइज़", "kind.colours": "रंग", "kind.categories": "श्रेणियाँ", "kind.units": "इकाइयाँ", "kind.godowns": "गोदाम और दुकानें", "kind.taxes": "कर दरें", "kind.terms": "भुगतान शर्तें",
  "team.members": "सदस्य", "team.invite": "किसी को बुलाएँ", "team.role": "भूमिका", "team.ch": "CH एक्सेस", "team.chManager": "CH मैनेजर",
  "lang.label": "भाषा",
};
const gu: Dict = {
  "nav.home": "હોમ", "nav.team": "ટીમ", "nav.security": "સુરક્ષા", "nav.settings": "સેટિંગ્સ", "nav.products": "ઉત્પાદનો", "nav.pricelists": "ભાવ યાદી", "nav.ch": "CH બુક", "nav.signout": "સાઇન આઉટ",
  "home.welcome": "સ્વાગત છે", "home.ready": "તમારી ટીમ તૈયાર છે", "home.invite": "સાથીઓને બોલાવો", "home.soon": "જલ્દી",
  "common.save": "સાચવો", "common.add": "ઉમેરો", "common.archive": "આર્કાઇવ કરો", "common.restore": "પાછું લાવો", "common.delete": "કાઢી નાખો", "common.name": "નામ", "common.showArchived": "આર્કાઇવ બતાવો", "common.saved": "સાચવ્યું",
  "settings.title": "સેટિંગ્સ", "settings.company": "કંપની", "settings.numbering": "નંબરિંગ",
  "kind.sizes": "સાઇઝ", "kind.colours": "રંગો", "kind.categories": "શ્રેણીઓ", "kind.units": "એકમો", "kind.godowns": "ગોડાઉન અને દુકાનો", "kind.taxes": "કર દરો", "kind.terms": "ચુકવણીની શરતો",
  "team.members": "સભ્યો", "team.invite": "કોઈને બોલાવો", "team.role": "ભૂમિકા", "team.ch": "CH એક્સેસ", "team.chManager": "CH મેનેજર",
  "lang.label": "ભાષા",
};
const ar: Dict = {
  "nav.home": "الرئيسية", "nav.team": "الفريق", "nav.security": "الأمان", "nav.settings": "الإعدادات", "nav.products": "المنتجات", "nav.pricelists": "قوائم الأسعار", "nav.ch": "دفتر CH", "nav.signout": "تسجيل الخروج",
  "home.welcome": "مرحباً", "home.ready": "فريقك جاهز", "home.invite": "ادعُ زملاءك", "home.soon": "قريباً",
  "common.save": "حفظ", "common.add": "إضافة", "common.archive": "أرشفة", "common.restore": "استعادة", "common.delete": "حذف", "common.name": "الاسم", "common.showArchived": "إظهار المؤرشف", "common.saved": "تم الحفظ",
  "settings.title": "الإعدادات", "settings.company": "الشركة", "settings.numbering": "الترقيم",
  "kind.sizes": "المقاسات", "kind.colours": "الألوان", "kind.categories": "الفئات", "kind.units": "الوحدات", "kind.godowns": "المستودعات والمحلات", "kind.taxes": "معدلات الضريبة", "kind.terms": "شروط الدفع",
  "team.members": "الأعضاء", "team.invite": "ادعُ شخصاً", "team.role": "الدور", "team.ch": "صلاحية CH", "team.chManager": "مدير CH",
  "lang.label": "اللغة",
};
const DICTS: Record<Lang, Dict> = { en, hi, gu, ar };
const KEY = "dhagabook.lang";

interface Ctx { lang: Lang; setLang: (l: Lang) => void; t: (key: string) => string }
const I18nCtx = createContext<Ctx>({ lang: "en", setLang: () => undefined, t: (k) => en[k] ?? k });

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>("en");
  useEffect(() => { const s = localStorage.getItem(KEY) as Lang | null; if (s && s in LANGS) setLangState(s); }, []);
  // dir flips the whole layout: the stylesheet uses logical properties, so nothing else is needed.
  useEffect(() => { document.documentElement.lang = lang; document.documentElement.dir = RTL.includes(lang) ? "rtl" : "ltr"; }, [lang]);
  const setLang = useCallback((l: Lang) => { localStorage.setItem(KEY, l); setLangState(l); }, []);
  const t = useCallback((k: string) => DICTS[lang][k] ?? en[k] ?? k, [lang]);
  return <I18nCtx.Provider value={{ lang, setLang, t }}>{children}</I18nCtx.Provider>;
}
export const useI18n = () => useContext(I18nCtx);

export function LanguageSwitch() {
  const { lang, setLang, t } = useI18n();
  return (
    <label className="field" style={{ margin: 0 }}>
      <span className="muted" style={{ fontSize: 12 }}>{t("lang.label")}</span>
      <select value={lang} onChange={(e) => setLang(e.target.value as Lang)} style={{ minHeight: 36, marginTop: 4 }}>
        {Object.entries(LANGS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
      </select>
    </label>
  );
}
