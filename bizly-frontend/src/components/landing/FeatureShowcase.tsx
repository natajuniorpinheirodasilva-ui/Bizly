'use client'

import { useState, type ReactNode } from "react"
import { useFormatter, useTranslations } from "next-intl"
import { FileText, Search } from "lucide-react"
import RoleBadge from "@/components/RoleBadge"

// Features as a list next to a small preview of the matching Bizly screen. Hover, focus or tap picks one;
// on phones the preview opens right under the picked item.

const features = ["schedule", "link", "clients", "services", "cash", "commissions", "team", "pdf"] as const
type Feature = (typeof features)[number]

export default function FeatureShowcase() {
    const t = useTranslations("landing.features")
    const [active, setActive] = useState<Feature>("schedule")

    return (
        <div className="mt-12 grid gap-10 lg:grid-cols-[1fr_1.1fr] lg:gap-14">
            <ul className="flex flex-col gap-1">
                {features.map(f => {
                    const isActive = active === f
                    return (
                        <li key={f}>
                            <button
                                type="button"
                                aria-pressed={isActive}
                                onMouseEnter={() => setActive(f)}
                                onFocus={() => setActive(f)}
                                onClick={() => setActive(f)}
                                className={`group w-full cursor-pointer rounded-xl border-l-[3px] px-5 py-3.5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${isActive
                                    ? "border-primary bg-primary-light"
                                    : "border-transparent hover:border-primary-border hover:bg-surface-muted/60"}`}
                            >
                                <span className={`block font-display text-lg font-bold ${isActive ? "text-ink" : "text-foreground"}`}>
                                    {t(`items.${f}.title`)}
                                </span>
                                <span className="mt-1 block max-w-[30rem] leading-relaxed text-foreground-muted">{t(`items.${f}.text`)}</span>
                            </button>
                            {isActive && <div className="mt-3 mb-4 lg:hidden"><Preview feature={f} /></div>}
                        </li>
                    )
                })}
            </ul>

            <div className="hidden lg:block">
                <div className="sticky top-24">
                    <Preview feature={active} />
                </div>
            </div>
        </div>
    )
}

function Frame({ title, children }: { title: string; children: ReactNode }) {
    return (
        <div className="overflow-hidden rounded-2xl border border-border bg-background shadow-[0_30px_60px_-30px_rgba(15,47,95,0.35)]">
            <div className="flex items-center gap-1.5 border-b border-border bg-surface px-4 py-2.5" aria-hidden="true">
                <span className="h-2.5 w-2.5 rounded-full bg-border-strong" />
                <span className="h-2.5 w-2.5 rounded-full bg-border-strong" />
                <span className="h-2.5 w-2.5 rounded-full bg-border-strong" />
                <span className="ml-3 text-xs text-foreground-subtle">{title}</span>
            </div>
            <div className="min-h-[21rem] p-5 text-sm">{children}</div>
        </div>
    )
}

function Preview({ feature }: { feature: Feature }) {
    const t = useTranslations("landing.preview")
    const format = useFormatter()
    const brl = (n: number) => format.number(n, { style: "currency", currency: "BRL", maximumFractionDigits: 0 })
    const title = t(`${feature}.title`)

    switch (feature) {
        case "schedule": {
            const pros = ["Léo", "Carla", "Bia"]
            const hours = ["09:00", "10:00", "11:00", "12:00", "13:00"]
            const booked: Record<string, string> = { "0-0": "Rafael", "1-0": "Júlia", "0-1": "Diego", "2-1": "Paula", "1-2": "Bianca", "0-3": "Marcos", "2-4": "Helena", "1-4": "Tiago" }
            return (
                <Frame title={title}>
                    <div className="grid grid-cols-[3rem_repeat(3,1fr)] gap-1.5">
                        <span />
                        {pros.map(p => <span key={p} className="pb-1 font-semibold text-foreground">{p}</span>)}
                        {hours.map((h, row) => (
                            <div key={h} className="contents">
                                <span className="py-2 text-xs tabular-nums text-foreground-subtle">{h}</span>
                                {pros.map((p, col) => {
                                    const c = booked[`${col}-${row}`]
                                    return c
                                        ? <span key={p} className="rounded-md border-l-[3px] border-primary bg-primary-light px-2 py-2 text-xs font-medium text-primary-dark">{c}</span>
                                        : <span key={p} className="rounded-md border border-dashed border-border" />
                                })}
                            </div>
                        ))}
                    </div>
                    <p className="mt-4 text-xs text-foreground-muted">{t("schedule.note")}</p>
                </Frame>
            )
        }
        case "link":
            return (
                <Frame title={title}>
                    <p className="rounded-lg bg-surface-muted px-3 py-1.5 text-xs text-foreground-muted">/book/barbearia-navalha</p>
                    <p className="mt-4 font-display text-lg font-bold text-ink">Barbearia Navalha</p>
                    <p className="text-xs text-foreground-muted">{t("link.pick")}</p>
                    <ul className="mt-3 divide-y divide-border rounded-xl border border-border bg-surface">
                        {[["haircut", 30, 45], ["beard", 20, 30], ["both", 50, 70]].map(([k, min, price]) => (
                            <li key={k} className="flex items-center justify-between gap-3 px-4 py-3">
                                <span>
                                    <span className="block font-medium text-foreground">{t(`link.services.${k}`)}</span>
                                    <span className="text-xs text-foreground-muted">{t("minutes", { n: min as number })}, {brl(price as number)}</span>
                                </span>
                                <span className="rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-white">{t("link.choose")}</span>
                            </li>
                        ))}
                    </ul>
                </Frame>
            )
        case "clients":
            return (
                <Frame title={title}>
                    <div className="flex items-center gap-2 rounded-lg border border-primary bg-surface px-3 py-2 ring-2 ring-primary/20">
                        <Search className="h-4 w-4 text-foreground-subtle" aria-hidden="true" />
                        <span className="text-foreground">raf<span className="ml-px inline-block h-4 w-px translate-y-0.5 bg-foreground" /></span>
                    </div>
                    <ul className="mt-3 divide-y divide-border rounded-xl border border-border bg-surface">
                        {[["Rafael Souza", "(11) 98765-4321", "note1"], ["Rafaela Lima", "(11) 91234-5678", "note2"]].map(([n, phone, note]) => (
                            <li key={n} className="px-4 py-3">
                                <span className="flex justify-between gap-3">
                                    <span className="font-medium text-foreground">{n}</span>
                                    <span className="text-xs tabular-nums text-foreground-muted">{phone}</span>
                                </span>
                                <span className="mt-0.5 block text-xs text-foreground-muted">{t(`clients.${note}`)}</span>
                            </li>
                        ))}
                    </ul>
                </Frame>
            )
        case "services":
            return (
                <Frame title={title}>
                    <ul className="divide-y divide-border rounded-xl border border-border bg-surface">
                        {[["haircut", 30, 45], ["beard", 20, 30], ["both", 50, 70], ["color", 90, 160]].map(([k, min, price]) => (
                            <li key={k} className="grid grid-cols-[1fr_auto_auto] items-center gap-4 px-4 py-3">
                                <span className="font-medium text-foreground">{t(`link.services.${k}`)}</span>
                                <span className="text-xs text-foreground-muted">{t("minutes", { n: min as number })}</span>
                                <span className="w-16 text-right font-semibold tabular-nums text-foreground">{brl(price as number)}</span>
                            </li>
                        ))}
                    </ul>
                    <p className="mt-4 text-xs text-foreground-muted">{t("services.note")}</p>
                </Frame>
            )
        case "cash": {
            const months = [[62, 30], [70, 34], [58, 31], [81, 36], [77, 40], [92, 33]]
            return (
                <Frame title={title}>
                    <div className="grid grid-cols-3 gap-3">
                        {[["in", 12480, "text-foreground"], ["out", 4060, "text-foreground"], ["result", 8420, "text-primary"]].map(([k, v, c]) => (
                            <div key={k as string}>
                                <p className="text-xs text-foreground-muted">{t(`cash.${k}`)}</p>
                                <p className={`font-display text-lg font-bold ${c}`}>{brl(v as number)}</p>
                            </div>
                        ))}
                    </div>
                    <div className="mt-5 flex h-32 items-end gap-3 border-b border-border" aria-hidden="true">
                        {months.map(([a, b], i) => (
                            <div key={i} className="flex h-full flex-1 items-end gap-1">
                                <span className="flex-1 rounded-t bg-[var(--chart-1)]" style={{ height: `${a}%` }} />
                                <span className="flex-1 rounded-t bg-[var(--chart-2)]" style={{ height: `${b}%` }} />
                            </div>
                        ))}
                    </div>
                    <p className="mt-4 rounded-lg bg-surface px-3 py-2 text-xs text-foreground-muted">{t("cash.planned", { amount: brl(1200) })}</p>
                </Frame>
            )
        }
        case "commissions":
            return (
                <Frame title={title}>
                    <table className="w-full text-left">
                        <thead>
                            <tr className="text-xs text-foreground-muted">
                                <th className="pb-2 font-medium">{t("commissions.pro")}</th>
                                <th className="pb-2 font-medium">{t("commissions.rate")}</th>
                                <th className="pb-2 text-right font-medium">{t("commissions.earned")}</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-border">
                            {[["Léo", 40, 2340], ["Carla", 35, 1890], ["Bia", 50, 980]].map(([n, r, v]) => (
                                <tr key={n as string}>
                                    <td className="py-3 font-medium text-foreground">{n}</td>
                                    <td className="py-3 text-foreground-muted">{r}%</td>
                                    <td className="py-3 text-right font-semibold tabular-nums text-foreground">{brl(v as number)}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                    <p className="mt-4 rounded-lg bg-surface px-3 py-2 text-xs text-foreground-muted">{t("commissions.note")}</p>
                </Frame>
            )
        case "team":
            return (
                <Frame title={title}>
                    <ul className="divide-y divide-border rounded-xl border border-border bg-surface">
                        {([["you", "OWNER"], ["Carla", "ADMIN"], ["Léo", "STAFF"]] as const).map(([n, role]) => (
                            <li key={n} className="px-4 py-3">
                                <span className="flex items-center justify-between gap-3">
                                    <span className="font-medium text-foreground">{n === "you" ? t("team.you") : n}</span>
                                    <RoleBadge role={role} />
                                </span>
                                <span className="mt-0.5 block text-xs text-foreground-muted">{t(`team.sees.${role}`)}</span>
                            </li>
                        ))}
                    </ul>
                </Frame>
            )
        case "pdf":
            return (
                <Frame title={title}>
                    <div className="mx-auto max-w-64 rotate-[-1.5deg] rounded-md border border-border bg-white p-5 shadow-md">
                        <p className="font-display font-bold text-[#0f2f5f]">{t("pdf.doc")}</p>
                        <p className="text-[11px] text-slate-500">{t("pdf.period")}</p>
                        <div className="mt-4 space-y-2" aria-hidden="true">
                            {[90, 75, 82, 60, 88, 70, 66].map((w, i) => (
                                <span key={i} className="block h-1.5 rounded bg-slate-200" style={{ width: `${w}%` }} />
                            ))}
                        </div>
                    </div>
                    <p className="mt-6 flex items-center justify-center gap-2 text-xs text-foreground-muted">
                        <FileText className="h-4 w-4" aria-hidden="true" /> {t("pdf.note")}
                    </p>
                </Frame>
            )
    }
}
