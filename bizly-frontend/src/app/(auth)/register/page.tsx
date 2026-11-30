'use client'

import Link from "next/link"
import { CheckCircle2, Eye, EyeOff } from "lucide-react"
import { useState } from "react"
import Footer from "@/components/Footer"
import FormInput from "@/components/ui/FormInput"
import LocaleSwitcher from "@/components/LocaleSwitcher"
import { apiFetch } from "@/lib/api"
import { useApiError } from "@/lib/apiError"
import { useRouter } from "next/navigation"
import { useLocale, useTranslations } from "next-intl"
import { toast } from "sonner"

export default function Register() {
    const router = useRouter()
    const locale = useLocale()
    const t = useTranslations("auth")
    const tCommon = useTranslations("common")
    const tErrors = useTranslations("errors")
    const apiError = useApiError()

    const [seePassword, setSeePassword] = useState(false)

    const [companyName, setCompanyName] = useState<string>("")
    const [name, setName] = useState<string>("")
    const [email, setEmail] = useState<string>("")
    const [password, setPassword] = useState<string>("")

    const [isLoading, setIsLoading] = useState<boolean>(false)
    const [success, setSuccess] = useState<boolean>(false)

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
        setSuccess(false)

        try {
            const response = await apiFetch("/api/v1/auth/register", {
                method: "POST",
                body: JSON.stringify({
                    company_name: companyName,
                    name: name,
                    email: email,
                    password: password,
                    locale: locale
                })
            })

            const data = await response.json()

            if (!response.ok) {
                toast.error(apiError(data, tCommon("unexpectedError")))
                return
            }

            setSuccess(true)
            setTimeout(() => router.push("/login"), 1000)

        } catch {
            toast.error(tCommon("unexpectedError"))
        } finally {
            setIsLoading(false)
        }
    }

    return (
        <div className="flex min-h-screen flex-col bg-background text-foreground">
            <nav className="flex w-full items-center justify-between border-b border-border bg-navbar px-8 py-4 text-navbar-foreground">
                <Link
                    href="/"
                    className="cursor-pointer text-xl font-semibold tracking-tight"
                >
                    Biz<span className="text-primary">ly</span>
                </Link>
                <LocaleSwitcher />
            </nav>

            <main className="flex flex-1 items-center justify-center p-6 bg-surface/40">
                <div className="w-full max-w-lg rounded-2xl border border-border bg-surface p-10 shadow-xl">
                    <h1 className="mb-8 text-3xl font-bold tracking-tight text-foreground">
                        {t("register.title")}
                    </h1>

                    {success && (
                        <div className="mb-6 flex items-center gap-2 rounded-lg bg-green-500/10 p-4 text-sm text-green-500 border border-green-500/20">
                            <CheckCircle2 className="h-5 w-5" />
                            <p>{t("register.success")}</p>
                        </div>
                    )}

                    <form
                        onSubmit={handleRegister}
                        className="flex flex-col gap-5"
                    >
                        <div className="flex flex-col gap-2">
                            <label
                                htmlFor="company-name"
                                className="text-xs font-semibold uppercase tracking-wider text-foreground-muted"
                            >
                                {t("register.companyName")}
                            </label>
                            <FormInput
                                onChange={(e) => setCompanyName(e.target.value)}
                                value={companyName}
                                autoComplete="organization"
                                id="company-name"
                                type="text"
                                placeholder={t("register.companyPlaceholder")}
                            />
                        </div>

                        <div className="flex flex-col gap-2">
                            <label
                                htmlFor="name"
                                className="text-xs font-semibold uppercase tracking-wider text-foreground-muted"
                            >
                                {t("register.name")}
                            </label>
                            <FormInput
                                onChange={(e) => setName(e.target.value)}
                                value={name}
                                autoComplete="name"
                                id="name"
                                type="text"
                                placeholder={t("register.namePlaceholder")}
                            />
                        </div>

                        <div className="flex flex-col gap-2">
                            <label
                                htmlFor="email"
                                className="text-xs font-semibold uppercase tracking-wider text-foreground-muted"
                            >
                                {t("email")}
                            </label>
                            <FormInput
                                onChange={(e) => setEmail(e.target.value)}
                                value={email}
                                autoComplete="email"
                                id="email"
                                type="email"
                                placeholder={t("emailPlaceholder")}
                            />
                        </div>

                        <div className="flex flex-col gap-2">
                            <label
                                htmlFor="password"
                                className="text-xs font-semibold uppercase tracking-wider text-foreground-muted"
                            >
                                {t("password")}
                            </label>
                            <div className="relative flex items-center">
                                <FormInput
                                    onChange={(e) => setPassword(e.target.value)}
                                    value={password}
                                    autoComplete="new-password"
                                    id="password"
                                    type={seePassword ? "text" : "password"}
                                    placeholder="••••••••"
                                />

                                <button
                                    type="button"
                                    aria-label={seePassword ? t("hidePassword") : t("showPassword")}
                                    onClick={() => setSeePassword(!seePassword)}
                                    className="absolute right-3 text-foreground-muted hover:text-foreground transition-colors cursor-pointer top-1/2 -translate-y-1/2"
                                >

                                    {seePassword ?
                                        <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />
                                    }
                                </button>
                            </div>
                        </div>

                        <p className="text-xs text-foreground-muted">
                            {t.rich("register.terms", {
                                terms: (chunks) => <Link href="/terms" className="text-primary hover:underline">{chunks}</Link>,
                                privacy: (chunks) => <Link href="/privacy" className="text-primary hover:underline">{chunks}</Link>,
                            })}
                        </p>

                        <button
                            type="submit"
                            disabled={isLoading}
                            className={isLoading
                                ? "mt-2 cursor-not-allowed opacity-70 rounded-lg bg-primary py-3.5 text-base font-semibold text-white transition-all duration-300"
                                : "mt-2 cursor-pointer rounded-lg bg-primary py-3.5 text-base font-semibold text-white hover:bg-primary-hover hover:scale-101 transition-all duration-300"}                        >
                            {isLoading ? t("register.submitting") : t("register.submit")}
                        </button>
                    </form>

                    <div className="mt-8 border-t border-border pt-6 text-center">
                        <p className="text-sm text-foreground-muted">
                            {t("register.haveAccount")}{" "}
                            <Link
                                href="/login"
                                className="font-semibold text-primary hover:underline"
                            >
                                {t("register.login")}
                            </Link>
                        </p>
                    </div>
                </div>
            </main>

            <Footer />
        </div>
    )
}
