'use client'

import Link from "next/link"
import { useEffect, useState } from "react"
import { toast } from "sonner"
import { useTranslations } from "next-intl"
import { CircleCheck, Copy, ExternalLink, MessageCircle } from "lucide-react"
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
    hasServices: boolean
    staff: { id: string; name: string; bookable: boolean }[]
    usage: BookingUsage
}

const LEADS = [0, 30, 60, 120, 240, 720, 1440, 2880]
const MAX_DAYS = [7, 14, 30, 60, 90]
const STEPS = [10, 15, 20, 30, 60]

// Online booking settings: on/off, the public link, notice and window, who takes clients.
// goTo opens another settings tab (the business hours, when they are missing).
export default function BookingTab({ goTo }: { goTo?: (tab: "hours") => void }) {
    const t = useTranslations("settings.booking")
    const tCommon = useTranslations("common")
    const apiError = useApiError()
    const [s, setS] = useState<Settings | null>(null)
    const [isSaving, setIsSaving] = useState(false)
    // "all set" shows when the tab opens; after a save it goes away (the list comes back only if something is missing)
    const [showOk, setShowOk] = useState(true)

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
            setShowOk(false)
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

    // the switch can't be turned on while the public page would have nothing to offer (the API refuses it too)
    const blocked = !s.enabled && setupGaps(s).length > 0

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
                    <Readiness s={s} goTo={goTo} showOk={showOk} />

                    <label className={`flex items-start gap-3 ${blocked ? "cursor-not-allowed" : "cursor-pointer"}`}>
                        <input type="checkbox" className="mt-1 h-4 w-4 accent-primary disabled:cursor-not-allowed disabled:opacity-50" checked={s.enabled}
                            disabled={blocked} onChange={e => setS({ ...s, enabled: e.target.checked })} />
                        <span>
                            <span className={`block text-sm font-medium ${blocked ? "text-foreground-muted" : "text-foreground"}`}>{t("enable")}</span>
                            <span className="block text-xs text-foreground-muted">{blocked ? t("enableBlocked") : t("enableHint")}</span>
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
                        <SlugEditor slug={s.slug} onSaved={slug => setS({ ...s, slug })} />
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

// What is missing for the public page to have something to offer (mirrors bookingready.go in the API).
function setupGaps(s: Settings) {
    return [
        !s.hasHours && "hours",
        !s.hasServices && "services",
        !s.staff.some(m => m.bookable) && "staff",
    ].filter(Boolean) as ("hours" | "services" | "staff")[]
}

// What the public page needs to take bookings. Without any of it the client only sees "contact the business"
// (the public page doesn't say why), so the owner sees here what is missing.
function Readiness({ s, goTo, showOk }: { s: Settings; goTo?: (tab: "hours") => void; showOk: boolean }) {
    const t = useTranslations("settings.booking.ready")
    const action = "font-semibold underline underline-offset-2 hover:no-underline cursor-pointer"
    const gaps = setupGaps(s)
    const missing = [
        gaps.includes("hours") && <span key="hours">{t("hours")} <button type="button" onClick={() => goTo?.("hours")} className={action}>{t("hoursAction")}</button></span>,
        gaps.includes("services") && <span key="services">{t("services")} <Link href="/dashboard/services" className={action}>{t("servicesAction")}</Link></span>,
        gaps.includes("staff") && <span key="staff">{t("staff")}</span>,
        // switching on only makes sense once the rest is set up
        gaps.length === 0 && !s.enabled && <span key="off">{t("off")}</span>,
        !s.usage.accepting && <span key="quota">{t("quota")}</span>,
    ].filter(Boolean)

    if (missing.length === 0) {
        if (!showOk) return null
        return (
            <p className="flex items-center gap-2 rounded-lg bg-emerald-500/10 px-3 py-2 text-sm text-emerald-700 dark:text-emerald-300">
                <CircleCheck className="h-4 w-4 shrink-0" />{t("ok")}
            </p>
        )
    }
    return (
        <div className="rounded-lg bg-amber-500/10 px-3 py-2 text-sm text-amber-800 dark:text-amber-300">
            <p className="font-medium">{t("missing")}</p>
            <ul className="mt-1 list-disc space-y-0.5 pl-5">
                {missing.map((item, i) => <li key={i}>{item}</li>)}
            </ul>
        </div>
    )
}

// The link's address ("/book/navalha"): the owner can pick a short one. The old address stops working.
function SlugEditor({ slug, onSaved }: { slug: string; onSaved: (slug: string) => void }) {
    const t = useTranslations("settings.booking.slug")
    const tCommon = useTranslations("common")
    const apiError = useApiError()
    const [editing, setEditing] = useState(false)
    const [value, setValue] = useState(slug)
    const [saving, setSaving] = useState(false)

    async function save() {
        setSaving(true)
        try {
            const res = await apiFetch("/api/v1/settings/booking/slug", { method: "PUT", body: JSON.stringify({ slug: value }) })
            const data = await res.json().catch(() => null)
            if (!res.ok) {
                toast.error(apiError(data, tCommon("unexpectedError")))
                return
            }
            onSaved(data.slug)
            setEditing(false)
            toast.success(t("saved"))
        } catch {
            toast.error(tCommon("unexpectedError"))
        } finally {
            setSaving(false)
        }
    }

    if (!editing) {
        return (
            <button type="button" onClick={() => { setValue(slug); setEditing(true) }} className="text-xs font-medium text-primary hover:underline cursor-pointer">
                {t("change")}
            </button>
        )
    }
    return (
        <div className="space-y-2 rounded-lg border border-border bg-background p-3">
            <div className="flex items-center gap-1 text-sm">
                <span className="shrink-0 text-foreground-muted">/book/</span>
                <input value={value} maxLength={40} autoFocus aria-label={t("label")}
                    onChange={e => setValue(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ""))}
                    className={`${inputClass} font-mono`} />
            </div>
            <p className="text-xs text-foreground-muted">{t("hint")}</p>
            <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setEditing(false)} className={secondaryButtonClass}>{tCommon("cancel")}</button>
                <button type="button" onClick={save} disabled={saving || value === slug || value.length < 3} className={primaryButtonClass}>
                    {saving ? tCommon("saving") : tCommon("save")}
                </button>
            </div>
        </div>
    )
}
