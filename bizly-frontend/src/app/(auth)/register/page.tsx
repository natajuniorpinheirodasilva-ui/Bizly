'use client'

import Link from "next/link"
import { useState } from "react"
import { useRouter } from "next/navigation"
import { useLocale, useTranslations } from "next-intl"
import { toast } from "sonner"
import AuthShell, { AuthField, PasswordInput, authButtonClass } from "@/components/AuthShell"
import FormInput from "@/components/ui/FormInput"
import { apiFetch } from "@/lib/api"
import { useApiError } from "@/lib/apiError"

export default function Register() {
    const router = useRouter()
    const locale = useLocale()
    const t = useTranslations("auth")
    const tCommon = useTranslations("common")
    const tErrors = useTranslations("errors")
    const apiError = useApiError()

    const [companyName, setCompanyName] = useState("")
    const [name, setName] = useState("")
    const [email, setEmail] = useState("")
    const [password, setPassword] = useState("")
    const [isLoading, setIsLoading] = useState(false)

    async function handleRegister(e: React.FormEvent) {
        e.preventDefault()
        if (!companyName.trim() || !name.trim() || !email.trim() || !password.trim()) {
            toast.error(t("fieldsRequired"))
            return
        }
        if (password.length < 8) {
            toast.error(tErrors("auth.password_too_short"))
            return
        }
        if (password.length > 72) {
            toast.error(tErrors("auth.password_too_long"))
            return
        }

        setIsLoading(true)
        try {
            const response = await apiFetch("/api/v1/auth/register", {
                method: "POST",
                body: JSON.stringify({ company_name: companyName, name, email, password, locale }),
            })
            if (!response.ok) {
                toast.error(apiError(await response.json().catch(() => null), tCommon("unexpectedError")))
                return
            }

            // straight into the dashboard: log in with the same credentials (sets the session cookie)
            const login = await apiFetch("/api/v1/auth/login", {
                method: "POST",
                body: JSON.stringify({ email, password, remember: true }),
            })
            if (!login.ok) {
                toast.success(t("register.success"))
                router.push("/login")
                return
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
            title={t("register.title")}
            subtitle={t("register.subtitle")}
            below={<>{t("register.haveAccount")}{" "}<Link href="/login" className="font-semibold text-primary hover:underline">{t("register.login")}</Link></>}
        >
            <form onSubmit={handleRegister} className="flex flex-col gap-5">
                <AuthField label={t("register.companyName")} htmlFor="company-name">
                    <FormInput id="company-name" type="text" autoComplete="organization" maxLength={120}
                        placeholder={t("register.companyPlaceholder")} value={companyName} onChange={e => setCompanyName(e.target.value)} />
                </AuthField>
                <AuthField label={t("register.name")} htmlFor="name">
                    <FormInput id="name" type="text" autoComplete="name" maxLength={120}
                        placeholder={t("register.namePlaceholder")} value={name} onChange={e => setName(e.target.value)} />
                </AuthField>
                <AuthField label={t("email")} htmlFor="email">
                    <FormInput id="email" type="email" autoComplete="email"
                        placeholder={t("emailPlaceholder")} value={email} onChange={e => setEmail(e.target.value)} />
                </AuthField>
                <AuthField label={t("password")} htmlFor="password" hint={t("register.passwordHint")}>
                    <PasswordInput id="password" autoComplete="new-password" maxLength={72} value={password} onChange={e => setPassword(e.target.value)} />
                </AuthField>

                <p className="text-xs leading-relaxed text-foreground-muted">
                    {t.rich("register.terms", {
                        terms: (chunks) => <Link href="/terms" className="text-primary hover:underline">{chunks}</Link>,
                        privacy: (chunks) => <Link href="/privacy" className="text-primary hover:underline">{chunks}</Link>,
                    })}
                </p>

                <button type="submit" disabled={isLoading} className={authButtonClass}>
                    {isLoading ? t("register.submitting") : t("register.submit")}
                </button>
            </form>
        </AuthShell>
    )
}
