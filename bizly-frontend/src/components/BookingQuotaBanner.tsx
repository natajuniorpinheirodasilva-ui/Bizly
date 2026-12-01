'use client'

import { useEffect, useState } from "react"
import { useLocale, useTranslations } from "next-intl"
import { toast } from "sonner"
import { apiFetch } from "@/lib/api"
import { useApiError } from "@/lib/apiError"
import { useSession } from "@/components/Session"

type Usage = {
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

const WARN_AT = 0.8

// Online booking quota on the dashboard (owner/admin): a warning from 80%, and at 100% the question
// "turn on pay as you go?" (paid plans) or the invitation to subscribe (trial).
export default function BookingQuotaBanner() {
    const t = useTranslations("bookingQuota")
    const locale = useLocale()
    const apiError = useApiError()
    const { me, isManager } = useSession()
    const [usage, setUsage] = useState<Usage | null>(null)
    const [enabled, setEnabled] = useState(false)
    const [dismissed, setDismissed] = useState(false)
    const [isSaving, setIsSaving] = useState(false)

    useEffect(() => {
        if (!me || !isManager) return
        let ignore = false
        apiFetch("/api/v1/settings/booking")
            .then(res => (res.ok ? res.json() : null))
            .then(data => {
                if (ignore || !data) return
                setUsage(data.usage)
                setEnabled(data.enabled)
                try {
                    setDismissed(localStorage.getItem(`bizly-quota-dismissed-${data.usage.month}`) === "1")
                } catch { /* private mode: show it */ }
            })
            .catch(() => {})
        return () => { ignore = true }
    }, [me, isManager])

    if (!usage || !enabled || usage.unlimited || usage.used < usage.quota * WARN_AT) return null

    const money = (v: number) => new Intl.NumberFormat(locale, { style: "currency", currency: usage.currency }).format(v)

    async function enableOverage() {
        setIsSaving(true)
        try {
            const res = await apiFetch("/api/v1/settings/booking/overage", { method: "PUT", body: JSON.stringify({ enabled: true }) })
            const data = await res.json().catch(() => null)
            if (!res.ok) {
                toast.error(apiError(data, t("enableFailed")))
                return
            }
            setUsage(data)
            toast.success(t("enabled"))
        } finally {
            setIsSaving(false)
        }
    }

    function dismiss() {
        setDismissed(true)
        try { localStorage.setItem(`bizly-quota-dismissed-${usage!.month}`, "1") } catch { /* ignore */ }
    }

    const bar = "border-b px-4 py-2.5 text-sm sm:px-6 lg:px-8"

    if (!usage.accepting) {
        if (dismissed) return null
        return (
            <div role="alert" className={`${bar} flex flex-wrap items-center gap-x-4 gap-y-2 border-danger-border bg-danger-light text-danger-dark`}>
                <span className="flex-1">
                    {usage.trial ? t("trialReached", { quota: usage.quota }) : t("reached", { quota: usage.quota, price: money(usage.overagePrice) })}
                </span>
                {!usage.trial && (
                    <span className="flex gap-2">
                        <button onClick={enableOverage} disabled={isSaving}
                            className="rounded-md bg-primary px-3 py-1 text-xs font-medium text-white hover:bg-primary-hover disabled:opacity-50 cursor-pointer">
                            {t("enable", { price: money(usage.overagePrice) })}
                        </button>
                        <button onClick={dismiss} className="rounded-md px-3 py-1 text-xs font-medium hover:underline cursor-pointer">{t("notNow")}</button>
                    </span>
                )}
            </div>
        )
    }

    if (usage.extra > 0) {
        return (
            <div className={`${bar} border-primary-border bg-primary-light text-primary-dark`}>
                {t("overage", { extra: usage.extra, cost: money(usage.extraCost) })}
            </div>
        )
    }

    return (
        <div className={`${bar} border-primary-border bg-primary-light text-primary-dark`}>
            {usage.trial ? t("trialWarning", { used: usage.used, quota: usage.quota }) : t("warning", { used: usage.used, quota: usage.quota })}
        </div>
    )
}
