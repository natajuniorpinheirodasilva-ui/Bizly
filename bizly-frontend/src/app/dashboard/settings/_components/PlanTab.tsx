'use client'

import { useEffect, useState } from "react"
import { toast } from "sonner"
import { useLocale, useTranslations } from "next-intl"
import { apiFetch } from "@/lib/api"
import OverageToggle, { type BookingUsage } from "./OverageToggle"
import { Card } from "./ui"

type Subscription = {
    plan_id: "SOLO" | "TEAM" | "BUSINESS"
    status: "TRIALING" | "ACTIVE" | "PAST_DUE" | "CANCELED"
    trial_ends_at: string | null
    max_staff: number | null
    staff_count: number
    access: "full" | "read_only"
    export_limits: { max_days: number; max_rows: number; per_day: number }
    exports_today: number
}

const STATUS_STYLE: Record<Subscription["status"], string> = {
    TRIALING: "bg-blue-500/15 text-blue-700 dark:text-blue-300",
    ACTIVE: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
    PAST_DUE: "bg-amber-500/15 text-amber-700 dark:text-amber-300",
    CANCELED: "bg-red-500/15 text-red-700 dark:text-red-300",
}

function Meter({ label, used, max, detail }: { label: string; used: number; max: number | null; detail?: string }) {
    const pct = max && Number.isFinite(used) ? Math.min(100, Math.round((used / max) * 100)) : 0
    return (
        <div>
            <div className="flex items-baseline justify-between text-sm">
                <span className="font-medium text-foreground">{label}</span>
                {max !== null && <span className="text-foreground-muted">{pct}%</span>}
            </div>
            {max !== null && (
                <div className="mt-2 h-2 w-full rounded-full bg-border">
                    <div className={`h-2 rounded-full ${pct >= 100 ? "bg-red-500" : pct >= 80 ? "bg-amber-500" : "bg-primary"}`} style={{ width: `${pct}%` }} />
                </div>
            )}
            {detail && <p className="mt-1 text-xs text-foreground-muted">{detail}</p>}
        </div>
    )
}

// Plan & usage: everything that has a limit, in one place (owner/admin).
export default function PlanTab() {
    const t = useTranslations("settings.plan")
    const tCommon = useTranslations("common")
    const locale = useLocale()
    const [sub, setSub] = useState<Subscription | null>(null)
    const [usage, setUsage] = useState<BookingUsage | null>(null)
    const [trialDays, setTrialDays] = useState(0)

    useEffect(() => {
        let ignore = false
        Promise.all([apiFetch("/api/v1/subscription"), apiFetch("/api/v1/settings/booking")])
            .then(async ([subRes, bookingRes]) => {
                if (ignore) return
                if (!subRes.ok) return toast.error(t("loadFailed"))
                const data = await subRes.json()
                const booking = bookingRes.ok ? await bookingRes.json() : null
                if (ignore) return
                setSub(data)
                if (data.trial_ends_at) {
                    setTrialDays(Math.max(0, Math.ceil((new Date(data.trial_ends_at).getTime() - Date.now()) / 86_400_000)))
                }
                if (booking) setUsage(booking.usage)
            })
            .catch(() => { if (!ignore) toast.error(tCommon("unexpectedError")) })
        return () => { ignore = true }
    }, [t, tCommon])

    if (!sub) return <div className="h-64 animate-pulse rounded-xl border border-border bg-surface" />

    const limits = sub.export_limits
    // an older API doesn't send it: show 0 instead of "NaN%"
    const exportsToday = sub.exports_today ?? 0

    return (
        <div className="space-y-6">
            <Card title={t("planTitle")} description={t("planDescription")}>
                <div className="space-y-3">
                    <div className="flex flex-wrap items-center gap-3">
                        <span className="text-2xl font-semibold text-foreground">{t(`plans.${sub.plan_id}`)}</span>
                        <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${STATUS_STYLE[sub.status]}`}>{t(`status.${sub.status}`)}</span>
                    </div>
                    {sub.status === "TRIALING" && sub.trial_ends_at && (
                        <p className="text-sm text-foreground-muted">
                            {t("trialEnds", { days: trialDays, date: new Date(sub.trial_ends_at).toLocaleDateString(locale, { day: "numeric", month: "long" }) })}
                        </p>
                    )}
                    {sub.access === "read_only" && <p className="text-sm text-red-500">{t("readOnly")}</p>}
                    <p className="rounded-lg bg-background px-3 py-2 text-xs text-foreground-muted">{t("changeSoon")}</p>
                </div>
            </Card>

            <Card title={t("teamTitle")}>
                <Meter
                    label={sub.max_staff ? t("teamCount", { used: sub.staff_count, max: sub.max_staff }) : t("teamUnlimited", { used: sub.staff_count })}
                    used={sub.staff_count}
                    max={sub.max_staff}
                    detail={t("teamHint")}
                />
            </Card>

            {usage && (
                <Card title={t("bookingTitle")} description={usage.unlimited ? undefined : t("bookingDescription")}>
                    <OverageToggle usage={usage} onChange={setUsage} />
                </Card>
            )}

            <Card title={t("exportsTitle")} description={t("exportsDescription", { days: limits.max_days, rows: limits.max_rows.toLocaleString(locale) })}>
                <Meter
                    label={t("exportsToday", { used: exportsToday, max: limits.per_day })}
                    used={exportsToday}
                    max={limits.per_day}
                    detail={sub.status === "TRIALING" ? t("exportsTrial") : t("exportsHint")}
                />
            </Card>
        </div>
    )
}
