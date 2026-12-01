'use client'

import { useState } from "react"
import { useFormatter, useTranslations } from "next-intl"
import { Check } from "lucide-react"

// Hero demo: the client's booking page (phone) next to the owner's day. Picking a free time on the
// phone marks it in the schedule, the way the real /book/{slug} link does.

const businesses = ["barber", "beauty", "clinic"] as const
type Business = (typeof businesses)[number]

const slots = ["09:00", "10:00", "11:00", "13:00", "14:00", "15:00", "16:00"]

// already booked times and who booked them (names stay the same in every language)
const taken: Record<Business, Record<string, string>> = {
    barber: { "09:00": "Rafael", "11:00": "Diego", "14:00": "Marcos" },
    beauty: { "10:00": "Júlia", "13:00": "Bianca", "15:00": "Paula" },
    clinic: { "09:00": "Sérgio", "10:00": "Helena", "16:00": "Tiago" },
}

const prices: Record<Business, number> = { barber: 70, beauty: 55, clinic: 120 }

export default function HeroDemo() {
    const t = useTranslations("landing.demo")
    const format = useFormatter()
    const [business, setBusiness] = useState<Business>("barber")
    const [booked, setBooked] = useState<string | null>(null)

    const b = (key: string) => t(`businesses.${business}.${key}`)
    const price = format.number(prices[business], { style: "currency", currency: "BRL" })

    function pickBusiness(next: Business) {
        setBusiness(next)
        setBooked(null)
    }

    return (
        <div className="w-full">
            <div role="group" aria-label={t("switchLabel")} className="mb-4 inline-flex rounded-full border border-border bg-surface p-1 text-sm">
                {businesses.map(id => (
                    <button
                        key={id}
                        type="button"
                        aria-pressed={business === id}
                        onClick={() => pickBusiness(id)}
                        className={`cursor-pointer rounded-full px-3.5 py-1.5 font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${business === id
                            ? "bg-ink text-background"
                            : "text-foreground-muted hover:text-foreground"}`}
                    >
                        {t(`businesses.${id}.label`)}
                    </button>
                ))}
            </div>

            <div className="grid gap-5 sm:grid-cols-[15rem_1fr] sm:items-start">
                {/* client's phone */}
                <div className="mx-auto w-full max-w-60 rounded-[2.25rem] border-[6px] border-ink bg-surface p-4 shadow-[0_24px_48px_-24px_rgba(42,31,27,0.45)]">
                    <div className="mx-auto mb-4 h-1.5 w-14 rounded-full bg-border-strong" aria-hidden="true" />
                    <p className="font-display text-lg font-bold leading-tight text-ink">{b("business")}</p>
                    <p className="mt-1 text-xs text-foreground-muted">{t("bookingWith", { pro: b("pro") })}</p>

                    <div className="mt-3 rounded-xl bg-background px-3 py-2.5">
                        <p className="text-sm font-semibold text-foreground">{b("service")}</p>
                        <p className="text-xs text-foreground-muted">{t("serviceMeta", { minutes: b("minutes"), price })}</p>
                    </div>

                    {booked ? (
                        <div className="mt-4 text-center">
                            <span className="mx-auto flex h-10 w-10 items-center justify-center rounded-full bg-highlight text-highlight-foreground">
                                <Check className="h-5 w-5" aria-hidden="true" />
                            </span>
                            <p className="mt-2 text-sm font-semibold text-foreground">{t("confirmed")}</p>
                            <p className="text-xs text-foreground-muted">{t("confirmedDetail", { time: booked, pro: b("pro") })}</p>
                            <button
                                type="button"
                                onClick={() => setBooked(null)}
                                className="mt-3 cursor-pointer text-xs font-semibold text-primary underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-primary"
                            >
                                {t("pickAnother")}
                            </button>
                        </div>
                    ) : (
                        <>
                            <p className="mt-4 mb-2 text-xs font-medium text-foreground-muted">{t("today")}</p>
                            <div className="grid grid-cols-3 gap-1.5">
                                {slots.filter(s => !taken[business][s]).map(s => (
                                    <button
                                        key={s}
                                        type="button"
                                        onClick={() => setBooked(s)}
                                        className="cursor-pointer rounded-lg border border-primary-border py-2 text-sm font-semibold text-primary transition-colors hover:bg-primary hover:text-white focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-primary"
                                    >
                                        {s}
                                    </button>
                                ))}
                            </div>
                        </>
                    )}
                </div>

                {/* owner's schedule */}
                <div className="rounded-2xl border border-border bg-surface">
                    <div className="flex items-baseline justify-between border-b border-border px-4 py-3">
                        <p className="font-display font-bold text-ink">{t("scheduleTitle")}</p>
                        <p className="text-sm text-foreground-muted">{b("pro")}</p>
                    </div>
                    <ol className="px-4 py-1">
                        {slots.map(s => {
                            const client = taken[business][s]
                            const isNew = booked === s
                            return (
                                <li key={s} className="flex items-center gap-3 border-b border-border/70 py-2 last:border-b-0">
                                    <span className="w-11 shrink-0 text-sm tabular-nums text-foreground-subtle">{s}</span>
                                    {isNew ? (
                                        <span className="relative flex-1 overflow-hidden rounded-md px-2.5 py-1">
                                            {/* the highlighter stroke: the only animation on the page */}
                                            <span className="absolute inset-0 origin-left bg-highlight motion-safe:animate-[stroke_450ms_ease-out]" aria-hidden="true" />
                                            <span className="relative flex flex-wrap items-baseline justify-between gap-x-2 text-sm text-highlight-foreground">
                                                <span className="font-semibold">{t("newClient")}</span>
                                                <span className="whitespace-nowrap text-xs">{t("viaLink")}</span>
                                            </span>
                                        </span>
                                    ) : client ? (
                                        <span className="flex-1 rounded-md bg-surface-muted px-2.5 py-1 text-sm text-foreground">
                                            {client} <span className="text-foreground-muted">{b("short")}</span>
                                        </span>
                                    ) : (
                                        <span className="flex-1 text-sm text-foreground-subtle">{t("free")}</span>
                                    )}
                                </li>
                            )
                        })}
                    </ol>
                    <p className="sr-only" aria-live="polite">{booked ? t("announce", { time: booked }) : ""}</p>
                </div>
            </div>

            <p className="mt-3 text-sm text-foreground-muted">{booked ? t("hintDone") : t("hint")}</p>
        </div>
    )
}
