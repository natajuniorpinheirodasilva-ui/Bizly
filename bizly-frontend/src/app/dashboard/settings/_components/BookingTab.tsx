'use client'

import { useEffect, useState } from "react"
import { toast } from "sonner"
import { useTranslations } from "next-intl"
import { Copy, ExternalLink, MessageCircle } from "lucide-react"
import { apiFetch } from "@/lib/api"
import { useApiError } from "@/lib/apiError"
import OverageToggle, { type BookingUsage } from "./OverageToggle"
import { Card, Field, inputClass, primaryButtonClass, secondaryButtonClass } from "./ui"

type Settings = {
    enabled: boolean
    slug: string
    leadMinutes: number
    maxDaysAhead: number
    stepMinutes: number
    hasHours: boolean
    staff: { id: string; name: string; bookable: boolean }[]
    usage: BookingUsage
}

const LEADS = [0, 30, 60, 120, 240, 720, 1440, 2880]
const MAX_DAYS = [7, 14, 30, 60, 90]
const STEPS = [10, 15, 20, 30, 60]

// Online booking settings: on/off, the public link, notice and window, who takes clients.
export default function BookingTab() {
    const t = useTranslations("settings.booking")
    const tCommon = useTranslations("common")
    const apiError = useApiError()
    const [s, setS] = useState<Settings | null>(null)
    const [isSaving, setIsSaving] = useState(false)

    useEffect(() => {
        let ignore = false
        apiFetch("/api/v1/settings/booking")
            .then(async res => {
                if (ignore) return
                if (!res.ok) return toast.error(t("loadFailed"))
                const data = await res.json()
                if (!ignore) setS(data)
            })
            .catch(() => { if (!ignore) toast.error(tCommon("unexpectedError")) })
        return () => { ignore = true }
    }, [t, tCommon])

    if (!s) return <div className="h-64 animate-pulse rounded-xl border border-border bg-surface" />

    const link = typeof window !== "undefined" ? `${window.location.origin}/book/${s.slug}` : `/book/${s.slug}`

    async function save() {
        if (!s) return
        setIsSaving(true)
        try {
            const res = await apiFetch("/api/v1/settings/booking", {
                method: "PUT",
                body: JSON.stringify({
                    enabled: s.enabled, leadMinutes: s.leadMinutes, maxDaysAhead: s.maxDaysAhead, stepMinutes: s.stepMinutes,
                    staff: s.staff.map(m => ({ id: m.id, bookable: m.bookable })),
                }),
            })
            const data = await res.json().catch(() => null)
            if (!res.ok) {
                toast.error(apiError(data, t("saveFailed")))
                return
            }
            setS(data)
            toast.success(t("saved"))
        } catch {
            toast.error(tCommon("unexpectedError"))
        } finally {
            setIsSaving(false)
        }
    }

    async function copy() {
        try {
            await navigator.clipboard.writeText(link)
            toast.success(t("copied"))
        } catch {
            toast.error(tCommon("unexpectedError"))
        }
    }

    const leadLabel = (m: number) => (m === 0 ? t("leadNone") : m < 60 ? t("leadMinutes", { count: m }) : m < 1440 ? t("leadHours", { count: m / 60 }) : t("leadDays", { count: m / 1440 }))

    return (
        <div className="space-y-6">
            <Card
                title={t("title")}
                description={t("description")}
                footer={<button onClick={save} disabled={isSaving} className={primaryButtonClass}>
                    {isSaving ? tCommon("saving") : t("save")}
                </button>}
            >
                <div className="space-y-5">
                    {!s.hasHours && (
                        <p className="rounded-lg bg-amber-500/10 px-3 py-2 text-sm text-amber-700 dark:text-amber-300">{t("noHours")}</p>
                    )}

                    <label className="flex cursor-pointer items-start gap-3">
                        <input type="checkbox" className="mt-1 h-4 w-4 accent-primary" checked={s.enabled}
                            onChange={e => setS({ ...s, enabled: e.target.checked })} />
                        <span>
                            <span className="block text-sm font-medium text-foreground">{t("enable")}</span>
                            <span className="block text-xs text-foreground-muted">{t("enableHint")}</span>
                        </span>
                    </label>

                    <div className="space-y-2">
                        <p className="text-sm font-medium text-foreground">{t("link")}</p>
                        <div className="flex flex-col gap-2 sm:flex-row">
                            <input readOnly value={link} className={`${inputClass} font-mono text-xs`} onFocus={e => e.target.select()} />
                            <div className="flex gap-2">
                                <button type="button" onClick={copy} className={secondaryButtonClass}><Copy className="h-4 w-4" />{t("copy")}</button>
                                <a href={`https://wa.me/?text=${encodeURIComponent(t("whatsappMessage", { link }))}`} target="_blank" rel="noreferrer"
                                    className={secondaryButtonClass}><MessageCircle className="h-4 w-4" />WhatsApp</a>
                                <a href={link} target="_blank" rel="noreferrer" className={secondaryButtonClass} aria-label={t("open")}>
                                    <ExternalLink className="h-4 w-4" />
                                </a>
                            </div>
                        </div>
                        {!s.enabled && <p className="text-xs text-foreground-muted">{t("linkOff")}</p>}
                    </div>

                    <div className="grid grid-cols-1 gap-5 sm:grid-cols-3">
                        <Field label={t("lead")} htmlFor="bk-lead" hint={t("leadHint")}>
                            <select id="bk-lead" className={inputClass} value={s.leadMinutes} onChange={e => setS({ ...s, leadMinutes: Number(e.target.value) })}>
                                {(LEADS.includes(s.leadMinutes) ? LEADS : [s.leadMinutes, ...LEADS]).map(m => <option key={m} value={m}>{leadLabel(m)}</option>)}
                            </select>
                        </Field>
                        <Field label={t("maxDays")} htmlFor="bk-days" hint={t("maxDaysHint")}>
                            <select id="bk-days" className={inputClass} value={s.maxDaysAhead} onChange={e => setS({ ...s, maxDaysAhead: Number(e.target.value) })}>
                                {(MAX_DAYS.includes(s.maxDaysAhead) ? MAX_DAYS : [s.maxDaysAhead, ...MAX_DAYS]).map(d => <option key={d} value={d}>{t("days", { count: d })}</option>)}
                            </select>
                        </Field>
                        <Field label={t("step")} htmlFor="bk-step" hint={t("stepHint")}>
                            <select id="bk-step" className={inputClass} value={s.stepMinutes} onChange={e => setS({ ...s, stepMinutes: Number(e.target.value) })}>
                                {STEPS.map(m => <option key={m} value={m}>{t("leadMinutes", { count: m })}</option>)}
                            </select>
                        </Field>
                    </div>

                    <div className="space-y-2">
                        <p className="text-sm font-medium text-foreground">{t("staffTitle")}</p>
                        <p className="text-xs text-foreground-muted">{t("staffHint")}</p>
                        <ul className="divide-y divide-border rounded-lg border border-border">
                            {s.staff.map(m => (
                                <li key={m.id}>
                                    <label className="flex cursor-pointer items-center gap-3 px-3 py-2 text-sm">
                                        <input type="checkbox" className="h-4 w-4 accent-primary" checked={m.bookable}
                                            onChange={e => setS({ ...s, staff: s.staff.map(x => (x.id === m.id ? { ...x, bookable: e.target.checked } : x)) })} />
                                        {m.name}
                                    </label>
                                </li>
                            ))}
                        </ul>
                    </div>
                </div>
            </Card>

            <Card title={t("usageTitle")} description={s.usage.unlimited ? t("usageUnlimited") : t("usageDescription")}>
                <OverageToggle usage={s.usage} onChange={usage => setS({ ...s, usage })} />
            </Card>
        </div>
    )
}
