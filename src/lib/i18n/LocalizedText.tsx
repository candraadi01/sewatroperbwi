"use client";

import { useEffect, useState } from "react";
import { useLanguage } from "./context";
import { translations, type Language } from "./translations";
import { interfacePhrase } from "./interface-phrases";

import { prepareLocalTranslation } from "./local-translator";
const results = new Map<string, Promise<string>>();
const keysByText = new Map(Object.entries(translations.id).map(([key,value]) => [value.trim().toLocaleLowerCase("id"),key]));

export function staticTranslation(text: string, language: Language) {
  if (language === "id") return text;
  const phrase = interfacePhrase(text,language);
  const key = keysByText.get(text.trim().toLocaleLowerCase("id"));
  const dictionary: Record<string,string> = translations[language];
  return phrase ?? (key ? dictionary[key] : undefined);
}

export function useLocalizedText(text: string) {
  const { language } = useLanguage();
  const translated = staticTranslation(text,language);
  const key = language + ":" + text;
  const [resolved,setResolved] = useState<{key:string;text:string}>();
  useEffect(() => {
    if (translated || !text.trim() || !/[\p{L}]/u.test(text)) return;
    let active = true;
    let work = results.get(key);
    if (!work) {
      work = prepareLocalTranslation(language).then(model => model ? model.translate(text) : text).catch(() => text);
      results.set(key,work);
    }
    void work.then(value => { if (active) setResolved({key,text:value}); });
    return () => { active=false; };
  },[key,language,text,translated]);
  return translated ?? (resolved?.key === key ? resolved.text : text);
}

export function LocalizedText({ text }: { text: string }) {
  return useLocalizedText(text);
}

export function LocalizedOption({ label, ...props }: React.ComponentProps<"option"> & {label: string}) {
  const translated = useLocalizedText(label);
  return <option {...props} value={props.value ?? label}>{translated}</option>;
}

export function LocalizedInput(props: React.ComponentProps<"input">) {
  const placeholder = useLocalizedText(props.placeholder ?? "");
  return <input {...props} placeholder={props.placeholder === undefined ? undefined : placeholder} />;
}

export function LocalizedTextarea(props: React.ComponentProps<"textarea">) {
  const placeholder = useLocalizedText(props.placeholder ?? "");
  return <textarea {...props} placeholder={props.placeholder === undefined ? undefined : placeholder} />;
}