import Link from "next/link"
import { useTranslations } from "next-intl"
import ThemeToggle from "@/components/ThemeToggle"
import Logo from "@/components/Logo"

// Public pages header. Logged-in visitors never see it on "/": proxy.ts sends them to the dashboard.
export default function SiteHeader({ sections = true }: { sections?: boolean }) {
    const t = useTranslations("landing.header")

    return (
        <header className="border-b border-border/70 bg-background/90 backdrop-blur supports-backdrop-filter:bg-background/75 sticky top-0 z-30">
            <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
                <Link href="/" aria-label="Bizly" className="rounded text-2xl focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-primary">
                    <Logo />
                </Link>

                {sections && (
                    <nav aria-label={t("navLabel")} className="hidden items-center gap-7 text-sm text-foreground-muted md:flex">
                        <a href="#recursos" className="underline-offset-8 decoration-2 decoration-primary transition-colors hover:text-foreground hover:underline">{t("features")}</a>
                        <a href="#planos" className="underline-offset-8 decoration-2 decoration-primary transition-colors hover:text-foreground hover:underline">{t("pricing")}</a>
                        <a href="#perguntas" className="underline-offset-8 decoration-2 decoration-primary transition-colors hover:text-foreground hover:underline">{t("faq")}</a>
                    </nav>
                )}

                <div className="flex items-center gap-1 sm:gap-3">
                    <ThemeToggle />
                    <Link href="/login" className="rounded-lg px-2 py-2 text-sm font-semibold text-foreground hover:text-primary focus-visible:outline-2 focus-visible:outline-primary">
                        {t("login")}
                    </Link>
                    <Link href="/register" className="rounded-lg bg-primary px-3.5 py-2 text-sm font-semibold text-white transition hover:bg-primary-hover motion-safe:hover:-translate-y-px focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">
                        {t("start")}
                    </Link>
                </div>
            </div>
        </header>
    )
}
