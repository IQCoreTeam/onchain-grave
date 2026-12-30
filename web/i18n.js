// The languages the yard speaks, in the order the picker lists them. Each one's
// words live in lang/<code>.js and are fetched when it is chosen; English is the
// fallback for a word a language lacks. {n}, {date} are filled in by t().
import en from "./lang/en.js";

export const LANGS = [
  ["en", "English"], ["ko", "한국어"], ["ja", "日本語"], ["ru", "Русский"],
  ["zh-CN", "简体中文"], ["zh-TW", "繁體中文"], ["es", "Español"], ["pt", "Português"], ["fr", "Français"], ["de", "Deutsch"],
  ["it", "Italiano"], ["nl", "Nederlands"], ["pl", "Polski"], ["uk", "Українська"], ["tr", "Türkçe"], ["ar", "العربية"],
  ["fa", "فارسی"], ["he", "עברית"], ["hi", "हिन्दी"], ["bn", "বাংলা"], ["ur", "اردو"], ["ta", "தமிழ்"],
  ["id", "Bahasa Indonesia"], ["ms", "Bahasa Melayu"], ["vi", "Tiếng Việt"], ["th", "ไทย"], ["tl", "Filipino"],
  ["sv", "Svenska"], ["no", "Norsk"], ["da", "Dansk"], ["fi", "Suomi"], ["cs", "Čeština"], ["el", "Ελληνικά"],
  ["hu", "Magyar"], ["ro", "Română"], ["bg", "Български"], ["hr", "Hrvatski"], ["sw", "Kiswahili"],
];
export const RTL = ["ar", "fa", "he", "ur"];

// A visitor's country, as the server reports it, picks the language they first see.
const SPOKEN = {
  ko: "KR", ja: "JP", ru: "RU BY KZ KG", "zh-CN": "CN SG", "zh-TW": "TW HK MO", es: "ES MX AR CO CL PE VE EC GT CU BO DO HN PY SV NI CR PA UY",
  pt: "BR PT AO MZ", fr: "FR SN CI CM CD", de: "DE AT CH LI", it: "IT SM", nl: "NL BE SR", pl: "PL", uk: "UA", tr: "TR",
  ar: "SA EG AE IQ JO KW QA BH OM LB SY YE LY TN DZ MA SD", fa: "IR AF", he: "IL", hi: "IN", bn: "BD", ur: "PK", ta: "LK",
  id: "ID", ms: "MY BN", vi: "VN", th: "TH", tl: "PH", sv: "SE", no: "NO", da: "DK", fi: "FI", cs: "CZ", el: "GR CY",
  hu: "HU", ro: "RO MD", bg: "BG", hr: "HR", sw: "KE TZ UG",
};
export const BY_COUNTRY = Object.fromEntries(Object.entries(SPOKEN).flatMap(([code, lands]) => lands.split(" ").map((land) => [land, code])));

// The picker's language for a browser tag such as "pt-BR", "zh-Hant-HK" or "nb".
export function langFor(tag) {
  const [base] = tag.toLowerCase().split("-"), alias = { nb: "no", nn: "no", fil: "tl", iw: "he", in: "id" }[base] || base;
  if (base === "zh") return /hant|tw|hk|mo/i.test(tag) ? "zh-TW" : "zh-CN";
  return LANGS.some(([code]) => code === alias) ? alias : "en";
}

export const TEXT = { en };
export async function learn(code) {
  TEXT[code] ||= (await import("./lang/" + code + ".js")).default;
}
