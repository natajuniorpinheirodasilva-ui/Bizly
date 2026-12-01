'use client'

import { useCallback, useEffect, useMemo, useState } from "react"
import { toast } from "sonner"
import { useLocale, useTranslations } from "next-intl"
import { TrendingUp, TrendingDown, Minus } from "lucide-react"
import { apiFetch } from "@/lib/api"
import { makeFormatters } from "./_components/format"
import {
    RevenueExpensesChart, ProfitChart, ActivityChart, ServicesChart, PeakHoursHeatmap,
    type Monthly, type PeakCell, type ServiceStat,
} from "./_components/charts"
import TransactionsCard from "./_components/TransactionsCard"
import CommissionsPanel from "./_components/CommissionsPanel"

type Tab = "overview" | "commissions"

type Analytics = {
    currency: string
    months: number
    totals: {
        revenue: number
        expenses: number // entries + commissions
        commissions: number
        profit: number
        appointmentRevenue: number
        manualRevenue: number
        expectedRevenue: number
        plannedIncome: number
        plannedExpenses: number
        appointments: number
        cancelled: number
        clients: number
        newClients: number
        services: number
    }
    monthly: Monthly[]
    peakHours: PeakCell[]
    byService: ServiceStat[]
}

const PERIODS = [3, 6, 12] as const
type Period = (typeof PERIODS)[number]

function StatTile({ label, value, detail }: { label: string; value: string; detail?: string }) {
    return (
        <div className="rounded-2xl border border-border bg-surface p-5 shadow-sm">
            <p className="text-sm text-foreground-muted">{label}</p>
            <p className="mt-1 text-2xl font-semibold text-foreground">{value}</p>
            {detail && <p className="mt-1 text-xs text-foreground-muted">{detail}</p>}
        </div>
    )
}

export default function AnalyticsPage() {
    const t = useTranslations("analytics")
    const tCommon = useTranslations("common")
    const locale = useLocale()
    const [tab, setTab] = useState<Tab>("overview")
    const [period, setPeriod] = useState<Period>(6)
    const [data, setData] = useState<Analytics | null>(null)
    const [isLoading, setIsLoading] = useState(true)
    const [forbidden, setForbidden] = useState(false)

    // bumped by the transactions card so the charts refresh after a change
    const [reloadKey, setReloadKey] = useState(0)
    const reload = useCallback(() => setReloadKey(k => k + 1), [])

    useEffect(() => {
        let ignore = false
        async function fetchAnalytics() {
            try {
                const res = await apiFetch(`/api/v1/analytics?months=${period}`)
                if (ignore) return
                if (res.status === 403) {
                    setForbidden(true)
                    return
                }
                if (!res.ok) {
                    toast.error(t("loadFailed"))
                    return
                }
                const json = await res.json()
                if (!ignore) setData(json)
            } catch {
                if (!ignore) toast.error(tCommon("unexpectedError"))
            } finally {
                if (!ignore) setIsLoading(false)
            }
        }
        fetchAnalytics()
        return () => { ignore = true }
    }, [period, reloadKey, t, tCommon])

    const currency = data?.currency ?? "BRL"
    const fmt = useMemo(() => makeFormatters(currency, locale), [currency, locale])

    if (forbidden) {
        return (
            <div className="rounded-2xl border border-border bg-surface p-10 text-center text-sm text-foreground-muted">
                {t("forbidden")}
            </div>
        )
    }

    const totals = data?.totals
    const profit = totals?.profit ?? 0
    const ProfitIcon = profit > 0 ? TrendingUp : profit < 0 ? TrendingDown : Minus
    const margin = totals && totals.revenue > 0 ? Math.round((profit / totals.revenue) * 100) : null

    return (
        <main className="space-y-6">
            <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
                <div>
                    <h1 className="text-2xl font-bold tracking-tight text-foreground">{t("title")}</h1>
                    <p className="mt-1 text-sm text-foreground-muted">{t("subtitle")}</p>
                </div>

                {tab === "overview" && <div role="radiogroup" aria-label={t("period")} className="flex rounded-lg border border-border bg-surface p-1 shadow-sm">
                    {PERIODS.map(p => (
                        <button
                            key={p}
                            role="radio"
                            aria-checked={period === p}
                            onClick={() => setPeriod(p)}
                            className={`rounded-md px-3 py-1.5 text-sm font-medium transition-colors cursor-pointer ${period === p
                                ? "bg-primary text-white"
                                : "text-foreground-muted hover:text-foreground"}`}
                        >
                            {t("months", { count: p })}
                        </button>
                    ))}
                </div>}
            </header>

            <div role="tablist" aria-label={t("title")} className="flex gap-1 border-b border-border">
                {(["overview", "commissions"] as const).map(k => (
                    <button
                        key={k}
                        role="tab"
                        aria-selected={tab === k}
                        onClick={() => setTab(k)}
                        className={`-mb-px border-b-2 px-4 py-2 text-sm font-medium transition-colors cursor-pointer ${tab === k
                            ? "border-primary text-foreground"
                            : "border-transparent text-foreground-muted hover:text-foreground"}`}
                    >
                        {t(`tabs.${k}`)}
                    </button>
                ))}
            </div>

            {tab === "commissions" ? (
                <CommissionsPanel mode="all" reloadKey={reloadKey} />
            ) : isLoading || !data || !totals ? (
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                    {Array.from({ length: 4 }).map((_, i) => (
                        <div key={i} className="h-72 animate-pulse rounded-2xl border border-border bg-surface" />
                    ))}
                </div>
            ) : (
                <>
                    {/* hero: profit or loss */}
                    <section className="grid grid-cols-1 gap-4 lg:grid-cols-[1.4fr_1fr_1fr]">
                        <div className="rounded-2xl border border-border bg-surface p-6 shadow-sm">
                            <div className="flex items-center gap-2 text-sm text-foreground-muted">
                                <ProfitIcon
                                    aria-hidden
                                    className="h-4 w-4"
                                    style={{ color: profit > 0 ? "var(--success-text)" : profit < 0 ? "var(--chart-negative)" : undefined }}
                                />
                                {t(profit > 0 ? "hero.profit" : profit < 0 ? "hero.loss" : "hero.breakEven", { months: period })}
                            </div>
                            <p className="mt-2 text-5xl font-semibold tracking-tight text-foreground">
                                {fmt.money(profit)}
                            </p>
                            <p className="mt-2 text-sm text-foreground-muted">
                                {margin !== null ? t("hero.margin", { margin }) : t("hero.noRevenue")}
                            </p>
                        </div>
                        <StatTile
                            label={t("tiles.revenue")}
                            value={fmt.money(totals.revenue)}
                            detail={t("tiles.revenueDetail", { appointments: fmt.money(totals.appointmentRevenue), other: fmt.money(totals.manualRevenue) })}
                        />
                        <StatTile
                            label={t("tiles.expected")}
                            value={fmt.money(totals.expectedRevenue)}
                            detail={totals.plannedIncome > 0
                                ? `${t("tiles.expectedDetail")} · ${t("tiles.plannedIncome", { amount: fmt.money(totals.plannedIncome) })}`
                                : t("tiles.expectedDetail")}
                        />
                    </section>

                    <section className="grid grid-cols-2 gap-4 lg:grid-cols-4">
                        <StatTile
                            label={t("tiles.expenses")}
                            value={fmt.money(totals.expenses)}
                            detail={[
                                totals.commissions > 0 ? t("tiles.expensesWithCommissions", { amount: fmt.money(totals.commissions) }) : null,
                                totals.plannedExpenses > 0 ? t("tiles.plannedExpenses", { amount: fmt.money(totals.plannedExpenses) }) : null,
                            ].filter(Boolean).join(" · ") || t("tiles.expensesDetail")}
                        />
                        <StatTile
                            label={t("tiles.appointments")}
                            value={fmt.count(totals.appointments)}
                            detail={t("tiles.appointmentsDetail", { count: totals.cancelled })}
                        />
                        <StatTile
                            label={t("tiles.clients")}
                            value={fmt.count(totals.clients)}
                            detail={t("tiles.clientsDetail", { count: totals.newClients })}
                        />
                        <StatTile label={t("tiles.services")} value={fmt.count(totals.services)} detail={t("tiles.servicesDetail")} />
                    </section>

                    {data.monthly.some(m => m.future) && (
                        <p className="text-xs text-foreground-muted">{t("chart.plannedHint")}</p>
                    )}

                    <section className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                        <RevenueExpensesChart data={data.monthly} fmt={fmt} />
                        <ProfitChart data={data.monthly} fmt={fmt} />
                        <PeakHoursHeatmap data={data.peakHours} />
                        <ActivityChart data={data.monthly} fmt={fmt} />
                        <ServicesChart data={data.byService} fmt={fmt} />
                        <TransactionsCard money={fmt.money} currency={currency} onChange={reload} />
                    </section>
                </>
            )}
        </main>
    )
}
