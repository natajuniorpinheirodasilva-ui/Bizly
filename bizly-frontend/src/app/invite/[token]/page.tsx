'use client'

import Link from "next/link"
import { useEffect, useState } from "react"
import { useParams, useRouter } from "next/navigation"
import { useLocale, useTranslations } from "next-intl"
import { toast } from "sonner"
import Cookies from "js-cookie"
import Footer from "@/components/Footer"
import FormInput from "@/components/ui/FormInput"
import LocaleSwitcher from "@/components/LocaleSwitcher"
import { apiFetch } from "@/lib/api"
import { useApiError } from "@/lib/apiError"
import { LOCALE_COOKIE } from "@/i18n/config"

type Invitation = { company_name: string; email: string; role: "ADMIN" | "STAFF" }

// Public page opened from the invitation link: creates the account and joins the business.
export default function InvitePage() {
    const { token } = useParams<{ token: string }>()
    const router = useRouter()
    const locale = useLocale()
    const t = useTranslations("invite")
    const tTeam = useTranslations("team")
    const tCommon = useTranslations("common")
    const apiError = useApiError()

    const [invitation, setInvitation] = useState<Invitation | null>(null)
    const [invalid, setInvalid] = useState(false)
    const [name, setName] = useState("")
    const [password, setPassword] = useState("")
    const [isSaving, setIsSaving] = useState(false)

    useEffect(() => {
        let ignore = false
        apiFetch(`/api/v1/invitations/${encodeURIComponent(token)}`)
            .then(async res => {
                if (ignore) return
                if (res.ok) setInvitation(await res.json())
                else setInvalid(true)
            })
            .catch(() => { if (!ignore) setInvalid(true) })
        return () => { ignore = true }
    }, [token])

    async function handleSubmit(e: React.FormEvent) {
        e.preventDefault()
        setIsSaving(true)
        try {
            const res = await apiFetch(`/api/v1/invitations/${encodeURIComponent(token)}/accept`, {
                method: "POST",
                body: JSON.stringify({ name, password, locale }),
            })
            const data = await res.json()
            if (!res.ok) {
                toast.error(apiError(data, tCommon("unexpectedError")))
                return
            }
            Cookies.set("bizly_token", data.access_token, { expires: 7 })
            Cookies.set(LOCALE_COOKIE, data.user.locale, { expires: 365, sameSite: "lax" })
            router.push("/dashboard")
            router.refresh()
        } catch {
            toast.error(tCommon("unexpectedError"))
        } finally {
            setIsSaving(false)
        }
    }

    return (
        <div className="flex min-h-screen flex-col bg-background text-foreground">
            <nav className="flex w-full items-center justify-between border-b border-border bg-navbar px-8 py-4 text-navbar-foreground">
                <Link href="/" className="cursor-pointer text-xl font-semibold tracking-tight">
                    Biz<span className="text-primary">ly</span>
                </Link>
                <LocaleSwitcher />
            </nav>

            <main className="flex flex-1 items-center justify-center bg-surface/40 p-6">
                <div className="w-full max-w-lg rounded-2xl border border-border bg-surface p-10 shadow-xl">
                    {invalid ? (
                        <div className="space-y-4 text-center">
                            <h1 className="text-2xl font-bold tracking-tight text-foreground">{t("invalidTitle")}</h1>
                            <p className="text-sm text-foreground-muted">{t("invalidBody")}</p>
                            <Link href="/login" className="inline-block font-semibold text-primary hover:underline">{t("goToLogin")}</Link>
                        </div>
                    ) : !invitation ? (
                        <p className="text-center text-sm text-foreground-muted">{t("loading")}</p>
                    ) : (
                        <>
                            <h1 className="text-3xl font-bold tracking-tight text-foreground">{t("title", { company: invitation.company_name })}</h1>
                            <p className="mt-2 mb-8 text-sm text-foreground-muted">
                                {t("subtitle", { role: tTeam(`roles.${invitation.role}`).toLowerCase() })}
                            </p>

                            <form onSubmit={handleSubmit} className="flex flex-col gap-5">
                                <div className="flex flex-col gap-2">
                                    <label htmlFor="email" className="text-xs font-semibold uppercase tracking-wider text-foreground-muted">{t("email")}</label>
                                    <FormInput id="email" type="email" value={invitation.email} readOnly disabled />
                                </div>
                                <div className="flex flex-col gap-2">
                                    <label htmlFor="name" className="text-xs font-semibold uppercase tracking-wider text-foreground-muted">{t("name")}</label>
                                    <FormInput id="name" type="text" autoComplete="name" required maxLength={120} placeholder={t("namePlaceholder")}
                                        value={name} onChange={e => setName(e.target.value)} />
                                </div>
                                <div className="flex flex-col gap-2">
                                    <label htmlFor="password" className="text-xs font-semibold uppercase tracking-wider text-foreground-muted">{t("password")}</label>
                                    <FormInput id="password" type="password" autoComplete="new-password" required minLength={8} maxLength={72}
                                        placeholder="••••••••" value={password} onChange={e => setPassword(e.target.value)} />
                                    <p className="text-xs text-foreground-muted">{t("passwordHint")}</p>
                                </div>
                                <button type="submit" disabled={isSaving}
                                    className="mt-2 cursor-pointer rounded-lg bg-primary py-3.5 text-base font-semibold text-white transition-colors hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-70">
                                    {isSaving ? t("submitting") : t("submit")}
                                </button>
                            </form>
                        </>
                    )}
                </div>
            </main>

            <Footer />
        </div>
    )
}
