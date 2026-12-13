"use client";
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";

export type Lang = "en" | "hi" | "gu" | "ar";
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
/** Menu and shortcut words. Anything missing here simply shows in English. */
const MENU_WORDS: Record<"hi" | "gu", Dict> = {
  hi: { Home: "होम", Sales: "बिक्री", Purchase: "खरीद", Inventory: "स्टॉक", Accounts: "हिसाब", Reports: "रिपोर्ट", Settings: "सेटिंग्स", Parties: "पार्टियाँ", Customers: "ग्राहक", Vendors: "विक्रेता", Agents: "एजेंट", Invoices: "इनवॉइस", Quotations: "कोटेशन", "Sales orders": "बिक्री ऑर्डर", "Credit notes": "क्रेडिट नोट", "Vendor bills": "खरीद बिल", "Debit notes": "डेबिट नोट", "Purchase orders": "खरीद ऑर्डर", Products: "प्रोडक्ट", Stock: "स्टॉक", Transfers: "ट्रांसफर", "Stock count": "स्टॉक गिनती", Payments: "भुगतान", Expenses: "खर्चे", "Cash and bank": "कैश और बैंक", Ledger: "खाता बही", "Day book": "रोज़नामचा", "Follow-ups": "फ़ॉलो-अप", Employees: "कर्मचारी", Attendance: "हाज़िरी", Payroll: "वेतन", Leave: "छुट्टी", Production: "उत्पादन", "Job work": "जॉब वर्क", WhatsApp: "व्हाट्सऐप", Chats: "चैट", "New invoice": "नया इनवॉइस", "Point of sale": "काउंटर बिक्री", "My attendance": "मेरी हाज़िरी", Leads: "लीड", Labels: "लेबल", "Delivery challans": "डिलीवरी चालान", Transporters: "ट्रांसपोर्टर" },
  gu: { Home: "હોમ", Sales: "વેચાણ", Purchase: "ખરીદી", Inventory: "સ્ટોક", Accounts: "હિસાબ", Reports: "રિપોર્ટ", Settings: "સેટિંગ્સ", Parties: "પાર્ટીઓ", Customers: "ગ્રાહકો", Vendors: "વેપારીઓ", Agents: "એજન્ટ", Invoices: "ઇન્વોઇસ", Quotations: "કોટેશન", "Sales orders": "વેચાણ ઓર્ડર", "Credit notes": "ક્રેડિટ નોટ", "Vendor bills": "ખરીદ બિલ", "Debit notes": "ડેબિટ નોટ", "Purchase orders": "ખરીદ ઓર્ડર", Products: "પ્રોડક્ટ", Stock: "સ્ટોક", Transfers: "ટ્રાન્સફર", "Stock count": "સ્ટોક ગણતરી", Payments: "ચુકવણી", Expenses: "ખર્ચ", "Cash and bank": "રોકડ અને બેંક", Ledger: "ખાતાવહી", "Day book": "રોજમેળ", "Follow-ups": "ફોલો-અપ", Employees: "કર્મચારી", Attendance: "હાજરી", Payroll: "પગાર", Leave: "રજા", Production: "ઉત્પાદન", "Job work": "જોબ વર્ક", WhatsApp: "વોટ્સએપ", Chats: "ચેટ", "New invoice": "નવું ઇન્વોઇસ", "Point of sale": "કાઉન્ટર વેચાણ", "My attendance": "મારી હાજરી", Leads: "લીડ", Labels: "લેબલ", "Delivery challans": "ડિલિવરી ચલણ", Transporters: "ટ્રાન્સપોર્ટર" },
};
const DICTS: Record<Lang, Dict> = { en, hi, gu, ar };
const KEY = "dhagabook.lang";

interface Ctx { lang: Lang; setLang: (l: Lang) => void; t: (key: string) => string; /** Translate a menu word (the English text itself is the key). */ w: (word: string) => string }
const I18nCtx = createContext<Ctx>({ lang: "en", setLang: () => undefined, t: (k) => en[k] ?? k, w: (x) => x });

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>("en");
  // Hindi and Gujarati cover the menu words; Arabic is hidden until it is translated for real.
  useEffect(() => { const v = localStorage.getItem(KEY); if (v === "hi" || v === "gu") setLangState(v); else localStorage.removeItem(KEY); }, []);
  // dir flips the whole layout: the stylesheet uses logical properties, so nothing else is needed.
  useEffect(() => { document.documentElement.lang = lang; document.documentElement.dir = RTL.includes(lang) ? "rtl" : "ltr"; }, [lang]);
  const setLang = useCallback((l: Lang) => { localStorage.setItem(KEY, l); setLangState(l); }, []);
  const t = useCallback((k: string) => DICTS[lang][k] ?? en[k] ?? k, [lang]);
  const w = useCallback((x: string) => (lang === "hi" || lang === "gu" ? MENU_WORDS[lang][x] ?? x : x), [lang]);
  return <I18nCtx.Provider value={{ lang, setLang, t, w }}>{children}</I18nCtx.Provider>;
}
export const useI18n = () => useContext(I18nCtx);

