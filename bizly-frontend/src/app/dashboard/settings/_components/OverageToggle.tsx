'use client'

import { useState } from "react"
import { toast } from "sonner"
import { useLocale, useTranslations } from "next-intl"
import { apiFetch } from "@/lib/api"
import { useApiError } from "@/lib/apiError"

export type BookingUsage = {
    month: string
    used: number
    quota: number
    unlimited: boolean
    trial: boolean
    overageEnabled: boolean
    overagePrice: number
    currency: string
    extra: number
    extraCost: number
    accepting: boolean
}

// Usage bar of this month's online bookings and the pay-as-you-go switch. Shown on the "Online booking"
// and "Plan & usage" tabs. On the trial the switch is visible but off, with the reason.
export default function OverageToggle({ usage, onChange }: { usage: BookingUsage; onChange: (u: BookingUsage) => void }) {
    const t = useTranslations("settings.booking")
    const tCommon = useTranslations("common")
    const locale = useLocale()
    const apiError = useApiError()
    const [isSaving, setIsSaving] = useState(false)

    const money = (v: number) => new Intl.NumberFormat(locale, { style: "currency", currency: usage.currency }).format(v)
    const pct = usage.unlimited ? 0 : Math.min(100, Math.round((usage.used / usage.quota) * 100))

    async function setOverage(enabled: boolean) {
        setIsSaving(true)
        try {
            const res = await apiFetch("/api/v1/settings/booking/overage", { method: "PUT", body: JSON.stringify({ enabled }) })
            const data = await res.json().catch(() => null)
            if (!res.ok) {
                toast.error(apiError(data, t("saveFailed")))
                return
            }
            onChange(data)
            toast.success(enabled ? t("overageOn") : t("overageOff"))
        } catch {
            toast.error(tCommon("unexpectedError"))
        } finally {
            setIsSaving(false)
        }
    }

    return (
        <div className="space-y-4">
            <div>
                <div className="flex items-baseline justify-between text-sm">
                    <span className="font-medium text-foreground">
                        {usage.unlimited ? t("usageCountUnlimited", { used: usage.used }) : t("usageCount", { used: usage.used, quota: usage.quota })}
                    </span>
                    {!usage.unlimited && <span className="text-foreground-muted">{pct}%</span>}
                </div>
                {!usage.unlimited && (
                    <div className="mt-2 h-2 w-full rounded-full bg-border">
                        <div className={`h-2 rounded-full ${pct >= 100 ? "bg-red-500" : pct >= 80 ? "bg-amber-500" : "bg-primary"}`} style={{ width: `${pct}%` }} />
                    </div>
                )}
                {!usage.accepting && <p className="mt-2 text-sm text-red-500">{usage.trial ? t("stoppedTrial") : t("stopped")}</p>}
            </div>

            {!usage.unlimited && (
                <label className={`flex items-start gap-3 ${usage.trial ? "cursor-not-allowed opacity-60" : "cursor-pointer"}`}>
                    <input type="checkbox" className="mt-1 h-4 w-4 accent-primary" checked={usage.overageEnabled}
                        disabled={isSaving || usage.trial} onChange={e => setOverage(e.target.checked)} />
                    <span>
                        <span className="block text-sm font-medium text-foreground">{t("overage", { price: money(usage.overagePrice) })}</span>
                        <span className="block text-xs text-foreground-muted">
                            {usage.trial ? t("overageTrial", { quota: usage.quota }) : t("overageHint")}
                        </span>
                    </span>
                </label>
            )}
            {usage.extra > 0 && <p className="text-sm text-foreground">{t("extraSoFar", { extra: usage.extra, cost: money(usage.extraCost) })}</p>}
        </div>
    )
}
