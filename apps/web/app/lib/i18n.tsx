"use client";
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";

/** The languages a person can pick. Saved on their account (users.language), so it follows them to every device. */
export type Lang = "en" | "hi" | "gu";
export const LANG_LABEL: Record<Lang, string> = { en: "English", hi: "हिन्दी", gu: "ગુજરાતી" };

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
/**
 * Words for the sidebar, the topbar, page titles and the most-used labels. The English text is the key.
 * Anything missing here shows in English, so a new screen never breaks.
 */
const WORDS: Record<"hi" | "gu", Dict> = {
  hi: {
    Home: "होम", Sales: "बिक्री", Purchase: "खरीद", Purchases: "खरीद", Inventory: "स्टॉक", Stock: "स्टॉक", Accounts: "हिसाब", Reports: "रिपोर्ट", Settings: "सेटिंग्स", Parties: "पार्टियाँ",
    Customers: "ग्राहक", Vendors: "विक्रेता", Agents: "एजेंट", Transporters: "ट्रांसपोर्टर", Invoices: "इनवॉइस", Quotations: "कोटेशन", "Sales orders": "बिक्री ऑर्डर", "Credit notes": "क्रेडिट नोट",
    "Vendor bills": "खरीद बिल", "Debit notes": "डेबिट नोट", "Purchase orders": "खरीद ऑर्डर", Products: "प्रोडक्ट", "Categories and options": "श्रेणियाँ और विकल्प", Transfers: "ट्रांसफर",
    "Stock count": "स्टॉक गिनती", "Bundles and rolls": "बंडल और रोल", Labels: "लेबल", Payments: "भुगतान", Expenses: "खर्चे", Ledger: "खाता बही", "Day book": "रोज़नामचा",
    "Cash and bank": "कैश और बैंक", "Follow-ups": "फ़ॉलो-अप", "GST and e-way": "GST और ई-वे", "e-Invoice": "ई-इनवॉइस", "e-Way bill": "ई-वे बिल", "GSTR-1": "GSTR-1", "GSTR-3B": "GSTR-3B",
    "HSN summary": "HSN सारांश", Production: "उत्पादन", "Production plan": "उत्पादन योजना", "Bill of materials": "सामग्री सूची", "Job work": "जॉब वर्क",
    "Staff and payroll": "स्टाफ और वेतन", Employees: "कर्मचारी", Attendance: "हाज़िरी", Leave: "छुट्टी", Payroll: "वेतन", Enquiries: "पूछताछ", WhatsApp: "व्हाट्सऐप", Chats: "चैट",
    "Send designs": "डिज़ाइन भेजें", Broadcasts: "ब्रॉडकास्ट", "Automatic messages": "अपने-आप संदेश", Messages: "संदेश", "Message log": "संदेश सूची", Templates: "टेम्पलेट",
    "Number and limits": "नंबर और सीमा", "My attendance": "मेरी हाज़िरी", "New invoice": "नया इनवॉइस", "Point of sale": "काउंटर बिक्री", "Delivery challans": "डिलीवरी चालान",
    "My account": "मेरा खाता", Notifications: "सूचनाएँ", "Stock summary": "स्टॉक सारांश", "Profit and loss": "लाभ और हानि", "Trial balance and balance sheet": "ट्रायल बैलेंस और बैलेंस शीट",
    "Cash flow": "कैश फ्लो", "Journal voucher": "जर्नल वाउचर", "Import and backup": "आयात और बैकअप", "Activity log": "गतिविधि लॉग", "Company details": "कंपनी का विवरण",
    "Taxes and GST rates": "कर और GST दरें", "Payment terms": "भुगतान शर्तें", Units: "इकाइयाँ", Users: "उपयोगकर्ता", "Roles and access": "भूमिका और पहुँच",
    "Sales by design and color": "डिज़ाइन और रंग के अनुसार बिक्री", "Share designs": "डिज़ाइन भेजें", "Ageing": "उधारी की आयु",
    Language: "भाषा", "Choose products": "उत्पाद चुनें", Save: "सहेजें", Cancel: "रद्द करें", "Sign out": "साइन आउट",
  },
  gu: {
    Home: "હોમ", Sales: "વેચાણ", Purchase: "ખરીદી", Purchases: "ખરીદી", Inventory: "સ્ટોક", Stock: "સ્ટોક", Accounts: "હિસાબ", Reports: "રિપોર્ટ", Settings: "સેટિંગ્સ", Parties: "પાર્ટીઓ",
    Customers: "ગ્રાહકો", Vendors: "વેપારીઓ", Agents: "એજન્ટ", Transporters: "ટ્રાન્સપોર્ટર", Invoices: "ઇન્વોઇસ", Quotations: "કોટેશન", "Sales orders": "વેચાણ ઓર્ડર", "Credit notes": "ક્રેડિટ નોટ",
    "Vendor bills": "ખરીદ બિલ", "Debit notes": "ડેબિટ નોટ", "Purchase orders": "ખરીદ ઓર્ડર", Products: "પ્રોડક્ટ", "Categories and options": "શ્રેણીઓ અને વિકલ્પો", Transfers: "ટ્રાન્સફર",
    "Stock count": "સ્ટોક ગણતરી", "Bundles and rolls": "બંડલ અને રોલ", Labels: "લેબલ", Payments: "ચુકવણી", Expenses: "ખર્ચ", Ledger: "ખાતાવહી", "Day book": "રોજમેળ",
    "Cash and bank": "રોકડ અને બેંક", "Follow-ups": "ફોલો-અપ", "GST and e-way": "GST અને ઈ-વે", "e-Invoice": "ઈ-ઇન્વોઇસ", "e-Way bill": "ઈ-વે બિલ", "GSTR-1": "GSTR-1", "GSTR-3B": "GSTR-3B",
    "HSN summary": "HSN સારાંશ", Production: "ઉત્પાદન", "Production plan": "ઉત્પાદન યોજના", "Bill of materials": "સામગ્રીની યાદી", "Job work": "જોબ વર્ક",
    "Staff and payroll": "સ્ટાફ અને પગાર", Employees: "કર્મચારી", Attendance: "હાજરી", Leave: "રજા", Payroll: "પગાર", Enquiries: "પૂછપરછ", WhatsApp: "વોટ્સએપ", Chats: "ચેટ",
    "Send designs": "ડિઝાઇન મોકલો", Broadcasts: "બ્રોડકાસ્ટ", "Automatic messages": "આપમેળે સંદેશ", Messages: "સંદેશા", "Message log": "સંદેશ યાદી", Templates: "ટેમ્પલેટ",
    "Number and limits": "નંબર અને મર્યાદા", "My attendance": "મારી હાજરી", "New invoice": "નવું ઇન્વોઇસ", "Point of sale": "કાઉન્ટર વેચાણ", "Delivery challans": "ડિલિવરી ચલણ",
    "My account": "મારું ખાતું", Notifications: "સૂચનાઓ", "Stock summary": "સ્ટોક સારાંશ", "Profit and loss": "નફો અને નુકસાન", "Trial balance and balance sheet": "ટ્રાયલ બેલેન્સ અને બેલેન્સ શીટ",
    "Cash flow": "કેશ ફ્લો", "Journal voucher": "જર્નલ વાઉચર", "Import and backup": "આયાત અને બેકઅપ", "Activity log": "પ્રવૃત્તિ લોગ", "Company details": "કંપનીની વિગત",
    "Taxes and GST rates": "કર અને GST દર", "Payment terms": "ચુકવણીની શરતો", Units: "એકમો", Users: "વપરાશકર્તાઓ", "Roles and access": "ભૂમિકા અને પહોંચ",
    "Sales by design and color": "ડિઝાઇન અને રંગ પ્રમાણે વેચાણ", "Share designs": "ડિઝાઇન મોકલો", Ageing: "ઉધારીની ઉંમર",
    Language: "ભાષા", "Choose products": "ઉત્પાદનો પસંદ કરો", Save: "સાચવો", Cancel: "રદ કરો", "Sign out": "સાઇન આઉટ",
  },
};
const DICTS: Record<Lang, Dict> = { en, hi, gu };
const LANGS = Object.keys(DICTS) as Lang[];

interface Ctx { lang: Lang; setLang: (l: Lang) => void; t: (key: string) => string; /** Translate a menu word, title or label (the English text itself is the key). */ w: (word: string) => string }
const I18nCtx = createContext<Ctx>({ lang: "en", setLang: () => undefined, t: (k) => en[k] ?? k, w: (x) => x });

/**
 * The language comes from the signed-in account (the app shell calls setLang with users.language after it loads).
 * Nothing is stored on the device, so a shared computer does not keep someone else's choice.
 */
export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>("en");
  // dir stays ltr: only English, Hindi and Gujarati are offered.
  useEffect(() => { document.documentElement.lang = lang; document.documentElement.dir = "ltr"; }, [lang]);
  const setLang = useCallback((l: Lang) => { setLangState(LANGS.includes(l) ? l : "en"); }, []);
  const t = useCallback((k: string) => DICTS[lang][k] ?? en[k] ?? k, [lang]);
  const w = useCallback((x: string) => (lang === "en" ? x : WORDS[lang][x] ?? x), [lang]);
  return <I18nCtx.Provider value={{ lang, setLang, t, w }}>{children}</I18nCtx.Provider>;
}
export const useI18n = () => useContext(I18nCtx);
