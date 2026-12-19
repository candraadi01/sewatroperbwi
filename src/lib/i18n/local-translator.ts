import type { Language } from "./translations";
type LocalTranslator = { translate(text: string): Promise<string> };
type TranslatorFactory = {
  availability(options: { sourceLanguage: string; targetLanguage: string }): Promise<string>;
  create(options: { sourceLanguage: string; targetLanguage: string }): Promise<LocalTranslator>;
};
const models = new Map<Language, Promise<LocalTranslator | null>>();

export function prepareLocalTranslation(language: Language) {
  if (language === "id") return Promise.resolve(null);
  const existing = models.get(language);
  if (existing) return existing;
  const factory = (globalThis as unknown as { Translator?: TranslatorFactory }).Translator;
  if (!factory) return Promise.resolve(null);
  const options = { sourceLanguage: "id", targetLanguage: language === "zh" ? "zh-Hans" : language };
  const work = factory.availability(options).then(status => status === "unavailable" ? null : factory.create(options)).catch(() => null);
  models.set(language,work);
  return work;
}
