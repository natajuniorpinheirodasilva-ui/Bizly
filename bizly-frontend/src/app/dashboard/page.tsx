'use client'

import { useEffect, useState } from "react"
import { Users, Calendar, TrendingUp, Wallet } from "lucide-react"
import { useLocale, useTranslations } from "next-intl"
import { apiFetch } from "@/lib/api"
import { toast } from "sonner"
import StatusBadge from "./schedule/_components/StatusBadge"
import type { AppointmentStatus } from "./schedule/_components/types"

type Money = { revenue: number; expenses: number; profit: number }

type Stats = {
    clients: number
    appointmentsToday: number
    currency: string
    // null for STAFF: the API doesn't send them the business's money
    finance: { today: Money; month: Money; expectedToday: number; awaitingToday: number; awaitingTodayCount: number } | null
}

type Appointment = {
    id: string
    clientName: string
    date: string
    time: string
    status: AppointmentStatus
}

type StatCard = { label: string; value: string; detail?: string; icon: typeof Users; tone?: "negative" }

export default function Dashboard() {
    const t = useTranslations("dashboard")
    const locale = useLocale()
    const [stats, setStats] = useState<Stats | null>(null)
    const [appointments, setAppointments] = useState<Appointment[]>([])
    const [isLoading, setIsLoading] = useState(true)

    useEffect(() => {
        async function fetchDashboardData() {
            try {
                const [statsRes, appointmentsRes] = await Promise.all([
                    apiFetch("/api/v1/dashboard/stats"),
                    apiFetch("/api/v1/appointments")
                ])

                if (statsRes.ok) {
                    setStats(await statsRes.json())
                }

                if (appointmentsRes.ok) {
                    const appointmentsData = await appointmentsRes.json()
                    setAppointments(appointmentsData.slice(0, 5))
                }
            } catch {
                toast.error(t("loadFailed"))
                return
            } finally {
                setIsLoading(false)
            }
        }
        fetchDashboardData()
    }, [t])

    const count = new Intl.NumberFormat(locale)
    const money = new Intl.NumberFormat(locale, { style: "currency", currency: stats?.currency ?? "BRL" })
    const finance = stats?.finance

    const statCards: StatCard[] = [
        { label: t("stats.clients"), value: stats ? count.format(stats.clients) : "—", icon: Users },
        { label: t("stats.appointmentsToday"), value: stats ? count.format(stats.appointmentsToday) : "—", icon: Calendar },
    ]
    if (finance) {
        statCards.push(
            {
                label: t("stats.revenueToday"),
                value: money.format(finance.today.revenue),
                // what is still coming today, and what already happened but nobody marked yet
                detail: [
                    finance.expectedToday > 0 ? t("stats.expectedToday", { amount: money.format(finance.expectedToday) }) : "",
                    finance.awaitingTodayCount > 0 ? t("stats.awaitingToday", { count: finance.awaitingTodayCount, amount: money.format(finance.awaitingToday) }) : "",
                ].filter(Boolean).join(" · ") || undefined,
                icon: TrendingUp,
            },
            {
                label: t("stats.profitMonth"),
                value: money.format(finance.month.profit),
                detail: t("stats.profitMonthDetail", { revenue: money.format(finance.month.revenue), expenses: money.format(finance.month.expenses) }),
                icon: Wallet,
                tone: finance.month.profit < 0 ? "negative" : undefined,
            },
        )
    }

    const tableHead = (
        <thead className="border-b border-border bg-background/50">
            <tr>
                <th className="px-4 py-3 font-medium text-foreground-muted">{t("recent.client")}</th>
                <th className="px-4 py-3 font-medium text-foreground-muted">{t("recent.date")}</th>
                <th className="px-4 py-3 font-medium text-foreground-muted">{t("recent.time")}</th>
                <th className="px-4 py-3 font-medium text-foreground-muted">{t("recent.status")}</th>
            </tr>
        </thead>
    )

    return (
        <div className="space-y-8">
            <div>
                <h1 className="text-2xl font-bold tracking-tight text-foreground">{t("title")}</h1>
                <p className="text-foreground-muted mt-1">{t("subtitle")}</p>
            </div>

            <div className={`grid grid-cols-1 gap-4 sm:grid-cols-2 ${statCards.length > 2 ? "lg:grid-cols-4" : ""}`}>
                {statCards.map((card) => (
                    <div key={card.label} className="rounded-2xl border border-border bg-surface p-6 shadow-sm">
                        <div className="flex items-center gap-4">
                            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-primary/10">
                                <card.icon className="h-6 w-6 text-primary" />
                            </div>
                            <div className="min-w-0">
                                <p className="text-sm font-medium text-foreground-muted">{card.label}</p>
                                <p className="text-2xl font-bold text-foreground"
                                    style={card.tone === "negative" ? { color: "var(--chart-negative)" } : undefined}>
                                    {isLoading ? <span className="animate-pulse">...</span> : card.value}
                                </p>
                                {!isLoading && card.detail && <p className="mt-0.5 text-xs text-foreground-muted">{card.detail}</p>}
                            </div>
                        </div>
                    </div>
                ))}
            </div>

            <div className="rounded-2xl border border-border bg-surface p-6 shadow-sm">
                <h2 className="text-lg font-semibold text-foreground mb-4">{t("recent.title")}</h2>
                {isLoading ? (
                    <div className="overflow-x-auto">
                        <table className="w-full text-left text-sm">
                            {tableHead}
                            <tbody className="divide-y divide-border">
                                {Array.from({ length: 3 }).map((_, i) => (
                                    <tr key={i} className="animate-pulse">
                                        <td className="px-4 py-3">
                                            <div className="h-4 w-28 rounded bg-border" />
                                        </td>

                                        <td className="px-4 py-3">
                                            <div className="h-4 w-20 rounded bg-border" />
                                        </td>

                                        <td className="px-4 py-3">
                                            <div className="h-4 w-12 rounded bg-border" />
                                        </td>

                                        <td className="px-4 py-3">
                                            <div className="h-5 w-16 rounded-full bg-border" />
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                ) : appointments.length === 0 ? (
                    <div className="flex items-center justify-center rounded-xl border border-dashed border-border/50 bg-background/50 py-12">
                        <p className="text-sm text-foreground-muted">{t("recent.empty")}</p>
                    </div>
                ) : (
                    <div className="overflow-x-auto">
                        <table className="w-full text-left text-sm">
                            {tableHead}
                            <tbody className="divide-y divide-border">
                                {appointments.map((item) => (
                                    <tr key={item.id} className="transition-colors hover:bg-background/50">
                                        <td className="px-4 py-3 font-medium text-foreground">
                                            {item.clientName}
                                        </td>

                                        <td className="px-4 py-3 text-foreground-muted">
                                            {formatDate(item.date, locale)}
                                        </td>

                                        <td className="px-4 py-3 text-foreground-muted">
                                            {item.time}
                                        </td>

                                        <td className="px-4 py-3">
                                            <StatusBadge status={item.status} />
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}
            </div>
        </div>
    )
}

// "2026-12-01" -> "01/12/2026" (pt-BR) / "12/1/2026" (en)
function formatDate(iso: string, locale: string) {
    const [y, m, d] = iso.split("-").map(Number)
    return new Date(y, m - 1, d).toLocaleDateString(locale)
}
