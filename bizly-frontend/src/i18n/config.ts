// Keep in sync with the API (users.locale CHECK and supportedLocales in locale.go).
export const locales = ["en", "pt-BR"] as const
export type Locale = (typeof locales)[number]

export const defaultLocale: Locale = "en"

// next-intl's default cookie name
export const LOCALE_COOKIE = "NEXT_LOCALE"

export function isLocale(value: string | undefined | null): value is Locale {
    return !!value && (locales as readonly string[]).includes(value)
}

// Picks the best supported locale from an Accept-Language header ("pt-BR,pt;q=0.9,en;q=0.8").
export function localeFromAcceptLanguage(header: string | null): Locale {
    if (!header) return defaultLocale
    for (const part of header.split(",")) {
        const tag = part.split(";")[0].trim().toLowerCase()
        if (tag.startsWith("pt")) return "pt-BR"
        if (tag.startsWith("en")) return "en"
    }
    return defaultLocale
}
