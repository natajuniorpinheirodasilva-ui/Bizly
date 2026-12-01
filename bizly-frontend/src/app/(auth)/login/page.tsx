'use client'

import Link from "next/link"
import { useState } from "react"
import { useRouter } from "next/navigation"
import { useTranslations } from "next-intl"
import { toast } from "sonner"
import Cookies from "js-cookie"
import AuthShell, { AuthField, PasswordInput, authButtonClass } from "@/components/AuthShell"
import FormInput from "@/components/ui/FormInput"
import { apiFetch } from "@/lib/api"
import { useApiError } from "@/lib/apiError"
import { LOCALE_COOKIE, isLocale } from "@/i18n/config"

export default function Login() {
    const router = useRouter()
    const t = useTranslations("auth")
    const tCommon = useTranslations("common")
    const apiError = useApiError()

    const [email, setEmail] = useState("")
    const [password, setPassword] = useState("")
    const [rememberMe, setRememberMe] = useState(true)
    const [isLoading, setIsLoading] = useState(false)

    async function handleLogin(e: React.FormEvent) {
        e.preventDefault()
        if (!email.trim() || !password.trim()) {
            toast.error(t("fieldsRequired"))
            return
        }

        setIsLoading(true)
        try {
            const response = await apiFetch("/api/v1/auth/login", {
                method: "POST",
                // the API answers with an HttpOnly session cookie; "remember me" keeps it after the browser closes
                body: JSON.stringify({ email, password, remember: rememberMe }),
            })
            const data = await response.json().catch(() => null)
            if (!response.ok) {
                toast.error(apiError(data, tCommon("unexpectedError")))
                return
            }

            // the account's language wins over the one picked on this device
            if (isLocale(data?.user?.locale)) {
                Cookies.set(LOCALE_COOKIE, data.user.locale, { expires: 365, sameSite: "lax" })
            }
            router.push("/dashboard")
            router.refresh()
        } catch {
            toast.error(tCommon("unexpectedError"))
        } finally {
            setIsLoading(false)
        }
    }

    return (
        <AuthShell
            title={t("login.title")}
            below={<>{t("login.noAccount")}{" "}<Link href="/register" className="font-semibold text-primary hover:underline">{t("login.register")}</Link></>}
        >
            <form onSubmit={handleLogin} className="flex flex-col gap-5">
                <AuthField label={t("email")} htmlFor="email">
                    <FormInput id="email" type="email" autoComplete="email" placeholder={t("emailPlaceholder")}
                        value={email} onChange={e => setEmail(e.target.value)} />
                </AuthField>

                <AuthField label={t("password")} htmlFor="password">
                    <PasswordInput id="password" autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} />
                </AuthField>

                <div className="flex items-center justify-between gap-4 text-sm">
                    <label className="flex cursor-pointer select-none items-center gap-2 text-foreground-muted">
                        <input type="checkbox" checked={rememberMe} onChange={e => setRememberMe(e.target.checked)}
                            className="h-4 w-4 cursor-pointer accent-primary" />
                        {t("login.rememberMe")}
                    </label>
                    <Link href="/passwordreset" className="font-medium text-foreground-muted hover:text-foreground">{t("login.forgot")}</Link>
                </div>

                <button type="submit" disabled={isLoading} className={authButtonClass}>
                    {isLoading ? t("login.submitting") : t("login.submit")}
                </button>
            </form>
        </AuthShell>
    )
}
