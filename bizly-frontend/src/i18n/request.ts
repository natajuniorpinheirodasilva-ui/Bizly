import { getRequestConfig } from "next-intl/server"
import { cookies, headers } from "next/headers"
import { LOCALE_COOKIE, isLocale, localeFromAcceptLanguage } from "./config"

// Locale comes from the cookie (set on login or by the language switcher),
// then from the browser's Accept-Language. URLs carry no locale prefix.
export default getRequestConfig(async () => {
    const cookieLocale = (await cookies()).get(LOCALE_COOKIE)?.value
    const locale = isLocale(cookieLocale)
        ? cookieLocale
        : localeFromAcceptLanguage((await headers()).get("accept-language"))

    return {
        locale,
        messages: (await import(`../../messages/${locale}.json`)).default,
    }
})
