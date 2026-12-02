import Link from "next/link"
import { useTranslations } from "next-intl"
import Logo from "@/components/Logo"
import ThemeToggle from "@/components/ThemeToggle"

// The 404 page. Also rendered by /admin for non-admins, so both must stay identical.
// One way out: a signed-in visitor can't open the landing page (proxy.ts sends them to the dashboard).
export default function NotFoundView({ loggedIn }: { loggedIn: boolean }) {
    const t = useTranslations("notFound")
    const slots = [
        { time: "09:00", label: t("slots.cut"), who: "Lucas" },
        { time: "10:30", label: t("slots.beard"), who: "Rafael" },
        null, // the missing one
        { time: "15:00", label: t("slots.combo"), who: "João" },
    ]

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

            <main className="flex flex-1 items-center justify-center px-4 py-14 sm:px-6">
                <div className="grid w-full max-w-5xl items-center gap-12 md:grid-cols-[1.1fr_1fr]">
                    <div>
                        <p className="text-sm font-semibold uppercase tracking-widest text-primary">{t("eyebrow")}</p>
                        <h1 className="mt-3 font-display text-4xl font-bold tracking-tight text-balance text-ink sm:text-5xl">
                            {t("title")}
                        </h1>
                        <p className="mt-4 max-w-md text-lg text-foreground-muted">{t("text")}</p>
                        <Link href={loggedIn ? "/dashboard" : "/"} className="mt-8 inline-flex items-center justify-center rounded-xl bg-primary px-6 py-3 font-semibold text-white transition hover:bg-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">
                            {loggedIn ? t("dashboard") : t("home")}
                        </Link>
                    </div>

                    {/* a day on the schedule with the 04:04 slot missing */}
                    <div aria-hidden="true" className="mx-auto w-full max-w-sm rounded-3xl border border-border bg-surface p-5 shadow-[0_24px_48px_-28px_rgba(42,31,27,0.35)] md:rotate-2">
                        <div className="mb-4 flex items-center justify-between">
                            <span className="font-display text-lg font-bold text-ink">{t("today")}</span>
                            <span className="font-mono text-xs text-foreground-subtle">404</span>
                        </div>
                        <ul className="space-y-2.5">
                            {slots.map((slot, i) => slot ? (
                                <li key={i} className="flex items-center gap-3 rounded-xl bg-primary-light px-3 py-2.5">
                                    <span className="font-mono text-sm font-semibold text-primary-dark">{slot.time}</span>
                                    <span className="min-w-0 flex-1 truncate text-sm text-foreground">{slot.label}</span>
                                    <span className="text-xs text-foreground-muted">{slot.who}</span>
                                </li>
                            ) : (
                                <li key={i} className="flex items-center gap-3 rounded-xl border-2 border-dashed border-border-strong px-3 py-3">
                                    <span className="rounded-md bg-highlight px-1.5 py-0.5 font-mono text-sm font-bold text-highlight-foreground">04:04</span>
                                    <span className="text-sm font-medium text-foreground-muted">{t("ghost")}</span>
                                </li>
                            ))}
                        </ul>
                    </div>
                </div>
            </main>
        </div>
    )
}
