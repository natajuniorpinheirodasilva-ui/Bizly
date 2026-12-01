'use client'

import { useEffect, useState } from "react"
import { toast } from "sonner"
import { useLocale, useTranslations } from "next-intl"
import { apiFetch } from "@/lib/api"
import { useApiError } from "@/lib/apiError"
import { Card, inputClass, primaryButtonClass } from "./ui"

type Day = { dayOfWeek: number; open: boolean; startTime: string; endTime: string }

// Monday first, like most business calendars. 0 = Sunday (matches JS Date.getDay and the API)
const DAY_ORDER = [1, 2, 3, 4, 5, 6, 0]

// day name in the reader's language (2024-01-07 was a Sunday)
const dayName = (day: number, locale: string) => {
    const name = new Date(2024, 0, 7 + day).toLocaleDateString(locale, { weekday: "long" })
    return name.charAt(0).toUpperCase() + name.slice(1)
}

function defaultWeek(): Day[] {
    return DAY_ORDER.map(d => ({ dayOfWeek: d, open: d >= 1 && d <= 5, startTime: "09:00", endTime: "18:00" }))
}

export default function HoursTab() {
    const t = useTranslations("settings.hours")
    const tCommon = useTranslations("common")
    const locale = useLocale()
    const apiError = useApiError()
    const [week, setWeek] = useState<Day[]>(defaultWeek())
    const [isLoading, setIsLoading] = useState(true)
    const [isSaving, setIsSaving] = useState(false)

    useEffect(() => {
        let ignore = false
        async function load() {
            try {
                const res = await apiFetch("/api/v1/settings/hours")
                if (ignore) return
                if (!res.ok) {
                    toast.error(t("loadFailed"))
                    return
                }
                const rows: { dayOfWeek: number; startTime: string; endTime: string }[] = await res.json()
                // nothing saved yet -> keep the Mon-Fri 9-18 suggestion
                if (ignore || rows.length === 0) return

                setWeek(DAY_ORDER.map(d => {
                    const row = rows.find(r => r.dayOfWeek === d)
                    return row
                        ? { dayOfWeek: d, open: true, startTime: row.startTime, endTime: row.endTime }
                        : { dayOfWeek: d, open: false, startTime: "09:00", endTime: "18:00" }
                }))
            } catch {
                if (!ignore) toast.error(tCommon("unexpectedError"))
            } finally {
                if (!ignore) setIsLoading(false)
            }
        }
        load()
        return () => { ignore = true }
    }, [t, tCommon])

    function update(dayOfWeek: number, patch: Partial<Day>) {
        setWeek(prev => prev.map(d => (d.dayOfWeek === dayOfWeek ? { ...d, ...patch } : d)))
    }

    function copyToAll(source: Day) {
        setWeek(prev => prev.map(d => (d.open ? { ...d, startTime: source.startTime, endTime: source.endTime } : d)))
        toast.success(t("copied"))
    }

    async function handleSave() {
        const invalid = week.find(d => d.open && d.startTime >= d.endTime)
        if (invalid) {
            toast.error(t("openAfterClose", { day: dayName(invalid.dayOfWeek, locale) }))
            return
        }

        setIsSaving(true)
        try {
            const payload = week
                .filter(d => d.open)
                .map(({ dayOfWeek, startTime, endTime }) => ({ dayOfWeek, startTime, endTime }))

            const res = await apiFetch("/api/v1/settings/hours", {
                method: "PUT",
                body: JSON.stringify(payload),
            })
            if (!res.ok) {
                toast.error(apiError(await res.json().catch(() => null), t("saveFailed")))
                return
            }
            toast.success(t("saved"))
        } catch {
            toast.error(tCommon("unexpectedError"))
        } finally {
            setIsSaving(false)
        }
    }

    return (
        <Card
            title={t("title")}
            description={t("description")}
            footer={
                <button onClick={handleSave} disabled={isSaving || isLoading} className={primaryButtonClass}>
                    {isSaving ? tCommon("saving") : t("save")}
                </button>
            }
        >
            <ul className="divide-y divide-border">
                {week.map(day => {
                    const label = dayName(day.dayOfWeek, locale)
                    return (
                        <li key={day.dayOfWeek} className="flex flex-col gap-3 py-3 sm:flex-row sm:items-center">
                            <label className="flex w-40 cursor-pointer items-center gap-3">
                                <input
                                    type="checkbox"
                                    checked={day.open}
                                    disabled={isLoading}
                                    onChange={e => update(day.dayOfWeek, { open: e.target.checked })}
                                    className="h-4 w-4 cursor-pointer accent-primary"
                                />
                                <span className="text-sm font-medium text-foreground">{label}</span>
                            </label>

                            {day.open ? (
                                <div className="flex flex-1 flex-wrap items-center gap-3">
                                    <input
                                        type="time"
                                        aria-label={t("openingLabel", { day: label })}
                                        value={day.startTime}
                                        onChange={e => update(day.dayOfWeek, { startTime: e.target.value })}
                                        className={`${inputClass} w-32`}
                                    />
                                    <span className="text-sm text-foreground-muted">{t("to")}</span>
                                    <input
                                        type="time"
                                        aria-label={t("closingLabel", { day: label })}
                                        value={day.endTime}
                                        onChange={e => update(day.dayOfWeek, { endTime: e.target.value })}
                                        className={`${inputClass} w-32`}
                                    />
                                    <button
                                        type="button"
                                        onClick={() => copyToAll(day)}
                                        className="text-xs font-medium text-primary hover:underline cursor-pointer"
                                    >
                                        {t("copyToAll")}
                                    </button>
                                </div>
                            ) : (
                                <span className="text-sm text-foreground-muted">{t("closed")}</span>
                            )}
                        </li>
                    )
                })}
            </ul>
        </Card>
    )
}
