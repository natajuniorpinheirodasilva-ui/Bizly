'use client'

import { useLocale, useTranslations } from "next-intl"
import { useRouter } from "next/navigation"
import { useTransition } from "react"
import { Languages } from "lucide-react"
import Cookies from "js-cookie"
import { LOCALE_COOKIE, locales, isLocale } from "@/i18n/config"

type Props = {
    className?: string
}

// Saves the choice in a cookie (read by the server on every request) and, when logged in,
// in the user's account so it follows them to other devices.
export default function LocaleSwitcher({ className = "" }: Props) {
    const locale = useLocale()
    const t = useTranslations()
    const router = useRouter()
    const [isPending, startTransition] = useTransition()

    async function changeLocale(next: string) {
        if (!isLocale(next) || next === locale) return

        Cookies.set(LOCALE_COOKIE, next, { expires: 365, sameSite: "lax" })
        // best effort: logged out this just gets a 401 (no redirect, unlike apiFetch)
        await fetch("/api/v1/auth/me", {
            method: "PATCH",
            credentials: "same-origin",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ locale: next }),
        }).catch(() => {})
        startTransition(() => router.refresh())
    }

    return (
        <label className={`flex items-center gap-2 text-sm ${className}`}>
            <Languages className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="sr-only">{t("common.language")}</span>
            <select
                value={locale}
                disabled={isPending}
                onChange={(e) => changeLocale(e.target.value)}
                className="cursor-pointer rounded-md border border-border bg-surface px-2 py-1 text-sm text-foreground focus:border-primary focus:outline-none disabled:opacity-60"
            >
                {locales.map((l) => (
                    <option key={l} value={l}>{t(`locales.${l}`)}</option>
                ))}
            </select>
        </label>
    )
}
