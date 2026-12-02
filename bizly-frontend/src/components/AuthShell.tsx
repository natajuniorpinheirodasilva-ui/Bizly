'use client'

import Link from "next/link"
import { useState, type ComponentPropsWithoutRef, type ReactNode } from "react"
import { Eye, EyeOff } from "lucide-react"
import { useTranslations } from "next-intl"
import Footer from "@/components/Footer"
import FormInput from "@/components/ui/FormInput"
import ThemeToggle from "@/components/ThemeToggle"
import Logo from "@/components/Logo"

// Shared frame of the account pages (login, sign-up, password, invitation): same header and type as the landing.
export default function AuthShell({ title, subtitle, children, below }: {
    title?: ReactNode
    subtitle?: ReactNode
    children: ReactNode
    below?: ReactNode
}) {
    return (
        <div className="flex min-h-screen flex-col bg-background text-foreground">
            <header className="border-b border-border/70">
                <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
                    <Link href="/" aria-label="Bizly" className="rounded text-2xl focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-primary">
                        <Logo />
                    </Link>
                    <ThemeToggle />
                </div>
            </header>

            <main className="flex flex-1 items-start justify-center px-4 py-12 sm:items-center sm:py-16">
                <div className="w-full max-w-md">
                    <div className="rounded-2xl border border-border bg-surface p-6 sm:p-9">
                        {title && <h1 className="font-display text-3xl font-bold tracking-tight text-ink">{title}</h1>}
                        {subtitle && <p className="mt-2 text-foreground-muted">{subtitle}</p>}
                        <div className={title || subtitle ? "mt-7" : ""}>{children}</div>
                    </div>
                    {below && <div className="mt-6 text-center text-sm text-foreground-muted">{below}</div>}
                </div>
            </main>

            <Footer />
        </div>
    )
}

export function AuthField({ label, htmlFor, hint, children }: { label: string; htmlFor: string; hint?: string; children: ReactNode }) {
    return (
        <div className="flex flex-col gap-1.5">
            <label htmlFor={htmlFor} className="text-sm font-medium text-foreground">{label}</label>
            {children}
            {hint && <p className="text-xs text-foreground-muted">{hint}</p>}
        </div>
    )
}

export function PasswordInput(props: Omit<ComponentPropsWithoutRef<"input">, "type">) {
    const t = useTranslations("auth")
    const [visible, setVisible] = useState(false)
    return (
        <div className="relative">
            <FormInput {...props} type={visible ? "text" : "password"} className="pr-11" />
            <button
                type="button"
                aria-label={visible ? t("hidePassword") : t("showPassword")}
                onClick={() => setVisible(!visible)}
                className="absolute right-3 top-1/2 -translate-y-1/2 cursor-pointer rounded text-foreground-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-primary"
            >
                {visible ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
            </button>
        </div>
    )
}

export const authButtonClass =
    "w-full cursor-pointer rounded-xl bg-primary py-3.5 text-base font-semibold text-white shadow-[0_10px_24px_-12px_color-mix(in_oklab,var(--primary)_70%,transparent)] transition hover:bg-primary-hover motion-safe:hover:-translate-y-0.5 active:translate-y-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-70"
