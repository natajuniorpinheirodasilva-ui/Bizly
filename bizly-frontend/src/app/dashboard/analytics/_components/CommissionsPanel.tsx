'use client'

import { useEffect, useMemo, useState } from "react"
import { useLocale, useTranslations } from "next-intl"
import { ChevronLeft, ChevronRight, Info } from "lucide-react"
import { apiFetch } from "@/lib/api"

type Row = {
    staffId: string
    name: string
    role: string
    active: boolean
    percent: number
    appointments: number
    revenue: number
    commission: number
    expectedAppointments: number
    expectedRevenue: number
    expectedCommission: number
}
type Report = {
    currency: string
    from: string
    to: string
    scope: "all" | "self"
    items: Row[]
    totals: {
        appointments: number
        revenue: number
        commission: number
        expectedAppointments: number
        expectedRevenue: number
        expectedCommission: number
    }
}

// offset 0 = current month on the user's clock
function monthBounds(offset: number) {
    const now = new Date()
    const first = new Date(now.getFullYear(), now.getMonth() + offset, 1)
    const last = new Date(first.getFullYear(), first.getMonth() + 1, 0)
    const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
    return { from: iso(first), to: iso(last), first }
}

function Tile({ label, value, detail, tone }: { label: string; value: string; detail?: string; tone?: "primary" }) {
    return (
        <div className="rounded-2xl border border-border bg-surface p-5 shadow-sm">
            <p className="text-sm text-foreground-muted">{label}</p>
            <p className={`mt-1 text-2xl font-semibold ${tone === "primary" ? "text-primary" : "text-foreground"}`}>{value}</p>
            {detail && <p className="mt-1 text-xs text-foreground-muted">{detail}</p>}
        </div>
    )
}

// mode "all": owner/admin, everyone's commissions. "self": a professional's own earnings.
// The API decides what each one gets; the mode only changes the layout.
export default function CommissionsPanel({ mode, reloadKey = 0 }: { mode: "all" | "self"; reloadKey?: number }) {
    const t = useTranslations("analytics.commissions")
    const locale = useLocale()
    const [offset, setOffset] = useState(0)
    const [report, setReport] = useState<Report | null>(null)
    const [state, setState] = useState<"loading" | "ready" | "locked" | "error">("loading")

    useEffect(() => {
        let ignore = false
        const { from, to } = monthBounds(offset)
        apiFetch(`/api/v1/reports/commissions?from=${from}&to=${to}`)
            .then(async res => {
                if (ignore) return
                if (res.status === 403) return setState("locked")
                if (!res.ok) return setState("error")
                const data: Report = await res.json()
                if (ignore) return
                setReport(data)
                setState("ready")
            })
            .catch(() => { if (!ignore) setState("error") })
        return () => { ignore = true }
    }, [offset, reloadKey])

    const money = useMemo(() => {
        const f = new Intl.NumberFormat(locale, { style: "currency", currency: report?.currency ?? "BRL" })
        return (v: number) => f.format(v)
    }, [locale, report?.currency])
    const percent = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 })
    const monthName = monthBounds(offset).first.toLocaleDateString(locale, { month: "long", year: "numeric" })
    const totals = report?.totals
    const me = mode === "self" ? report?.items[0] : undefined

    const monthNav = (
        <div className="flex items-center gap-2 text-sm">
            <button onClick={() => setOffset(o => o - 1)} aria-label={t("previous")}
                className="rounded-lg border border-border bg-surface p-1.5 cursor-pointer hover:bg-background">
                <ChevronLeft className="h-4 w-4" />
            </button>
            <span className="min-w-40 text-center font-medium capitalize text-foreground">{monthName}</span>
            <button onClick={() => setOffset(o => o + 1)} disabled={offset >= 1} aria-label={t("next")}
                className="rounded-lg border border-border bg-surface p-1.5 cursor-pointer hover:bg-background disabled:cursor-not-allowed disabled:opacity-40">
                <ChevronRight className="h-4 w-4" />
            </button>
        </div>
    )

    if (state === "locked") {
        return (
            <p className="rounded-2xl border border-dashed border-border bg-surface py-10 text-center text-sm text-foreground-muted">
                {t("planLocked")}
            </p>
        )
    }

    return (
        <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="flex max-w-2xl items-start gap-2 text-xs text-foreground-muted">
                    <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    {t("howItWorks")}
                </p>
                {monthNav}
            </div>

            {state === "error" ? (
                <p className="py-8 text-center text-sm text-foreground-muted">{t("loadFailed")}</p>
            ) : state === "loading" || !report || !totals ? (
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                    {Array.from({ length: 3 }).map((_, i) => <div key={i} className="h-28 animate-pulse rounded-2xl border border-border bg-surface" />)}
                </div>
            ) : (
                <>
                    <section className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                        <Tile
                            label={mode === "self" ? t("tiles.earned") : t("tiles.owed")}
                            value={money(totals.commission)}
                            detail={t("tiles.owedDetail", { count: totals.appointments, revenue: money(totals.revenue) })}
                            tone="primary"
                        />
                        <Tile
                            label={t("tiles.expected")}
                            value={money(totals.expectedCommission)}
                            detail={t("tiles.expectedDetail", { count: totals.expectedAppointments })}
                        />
                        {mode === "self" ? (
                            <Tile
                                label={t("tiles.rate")}
                                value={me ? `${percent.format(me.percent)}%` : "—"}
                                detail={me && me.percent === 0 ? t("selfNoRate") : t("tiles.rateDetail")}
                            />
                        ) : (
                            <Tile
                                label={t("tiles.total")}
                                value={money(totals.commission + totals.expectedCommission)}
                                detail={t("tiles.totalDetail")}
                            />
                        )}
                    </section>

                    {mode === "all" && (
                        <section className="rounded-2xl border border-border bg-surface p-5 shadow-sm">
                            <h2 className="mb-1 text-sm font-semibold text-foreground">{t("byProfessional")}</h2>
                            <p className="mb-4 text-xs text-foreground-muted">{t("zeroRate")}</p>
                            {report.items.length === 0 ? (
                                <p className="py-8 text-center text-sm text-foreground-muted">{t("empty")}</p>
                            ) : (
                                <div className="overflow-x-auto">
                                    <table className="w-full text-left text-sm">
                                        <thead>
                                            <tr className="border-b border-border text-xs">
                                                <th className="py-2 pr-2 font-medium text-foreground-muted">{t("columns.professional")}</th>
                                                <th className="py-2 pr-2 text-right font-medium text-foreground-muted">{t("columns.percent")}</th>
                                                <th className="py-2 pr-2 text-right font-medium text-foreground-muted">{t("columns.appointments")}</th>
                                                <th className="py-2 pr-2 text-right font-medium text-foreground-muted">{t("columns.revenue")}</th>
                                                <th className="py-2 pr-2 text-right font-medium text-foreground-muted">{t("columns.commission")}</th>
                                                <th className="py-2 text-right font-medium text-foreground-muted">{t("columns.expected")}</th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y divide-border">
                                            {report.items.map(r => (
                                                <tr key={r.staffId} className="hover:bg-background/50">
                                                    <td className="py-2.5 pr-2 text-foreground">
                                                        {r.name}
                                                        {!r.active && <span className="ml-2 text-xs text-foreground-muted">({t("removed")})</span>}
                                                    </td>
                                                    <td className="py-2.5 pr-2 text-right tabular-nums text-foreground-muted">{percent.format(r.percent)}%</td>
                                                    <td className="py-2.5 pr-2 text-right tabular-nums text-foreground-muted">{r.appointments}</td>
                                                    <td className="py-2.5 pr-2 text-right tabular-nums text-foreground-muted">{money(r.revenue)}</td>
                                                    <td className="py-2.5 pr-2 text-right font-semibold tabular-nums text-foreground">{money(r.commission)}</td>
                                                    <td className="py-2.5 text-right tabular-nums text-foreground-muted"
                                                        title={t("expectedTitle", { count: r.expectedAppointments, revenue: money(r.expectedRevenue) })}>
                                                        {money(r.expectedCommission)}
                                                    </td>
                                                </tr>
                                            ))}
                                        </tbody>
                                        <tfoot>
                                            <tr className="border-t border-border font-semibold">
                                                <td className="py-2.5 pr-2 text-foreground">{t("total")}</td>
                                                <td />
                                                <td className="py-2.5 pr-2 text-right tabular-nums text-foreground">{totals.appointments}</td>
                                                <td className="py-2.5 pr-2 text-right tabular-nums text-foreground">{money(totals.revenue)}</td>
                                                <td className="py-2.5 pr-2 text-right tabular-nums text-foreground">{money(totals.commission)}</td>
                                                <td className="py-2.5 text-right tabular-nums text-foreground-muted">{money(totals.expectedCommission)}</td>
                                            </tr>
                                        </tfoot>
                                    </table>
                                </div>
                            )}
                        </section>
                    )}
                </>
            )}
        </div>
    )
}
