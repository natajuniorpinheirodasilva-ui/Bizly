'use client'

import { useEffect, useState } from "react"
import { useLocale, useTranslations } from "next-intl"
import { toast } from "sonner"
import { Trash, X } from "lucide-react"
import { apiFetch } from "@/lib/api"
import { useApiError } from "@/lib/apiError"
import { SheetHandle, useSheetDrag } from "@/components/ui/useSheetDrag"
import { inputClass, primaryButtonClass, secondaryButtonClass } from "../../settings/_components/ui"

type ApiDay = { dayOfWeek: number; start: string; end: string; breakStart: string | null; breakEnd: string | null }
type TimeOff = { id: string; startsOn: string; endsOn: string; note: string | null }
type Row = { works: boolean; start: string; end: string; hasBreak: boolean; breakStart: string; breakEnd: string }

const ORDER = [1, 2, 3, 4, 5, 6, 0] // Monday first
const small = "min-w-0 rounded-md border border-border bg-background px-2 py-1 text-sm text-foreground focus:border-primary focus:outline-none"

// A professional's own hours (with a lunch break) and days off. Online booking only offers their free times.
export default function StaffScheduleModal({ member, onClose }: { member: { id: string; name: string }; onClose: () => void }) {
    const t = useTranslations("team.schedule")
    const tCommon = useTranslations("common")
    const locale = useLocale()
    const apiError = useApiError()
    const { sheetRef, dragProps } = useSheetDrag(onClose)
    const [custom, setCustom] = useState(false)
    const [rows, setRows] = useState<Record<number, Row> | null>(null)
    const [timeOff, setTimeOff] = useState<TimeOff[]>([])
    const [off, setOff] = useState({ startsOn: "", endsOn: "", note: "" })
    const [saving, setSaving] = useState(false)
    // two tabs: hours are saved with the button; days off are saved as soon as they are added or removed
    const [tab, setTab] = useState<"hours" | "off">("hours")
    const [savedState, setSavedState] = useState("") // what is on the server, to know if there is something to save

    useEffect(() => {
        let ignore = false
        Promise.all([apiFetch(`/api/v1/team/members/${member.id}/schedule`), apiFetch("/api/v1/settings/hours")])
            .then(async ([s, h]) => {
                if (ignore) return
                if (!s.ok) { toast.error(tCommon("unexpectedError")); return }
                const sched: { custom: boolean; days: ApiDay[]; timeOff: TimeOff[] } = await s.json()
                const hours: { dayOfWeek: number; startTime: string; endTime: string }[] = h.ok ? await h.json() : []
                // start from the professional's own hours, else from the business hours
                const base: Record<number, Row> = {}
                for (const d of ORDER) {
                    const own = sched.days.find(x => x.dayOfWeek === d)
                    const biz = hours.find(x => x.dayOfWeek === d)
                    const src = sched.custom ? own : biz && { start: biz.startTime, end: biz.endTime, breakStart: null, breakEnd: null }
                    base[d] = {
                        works: !!src, start: src?.start ?? "09:00", end: src?.end ?? "18:00",
                        hasBreak: !!own?.breakStart, breakStart: own?.breakStart ?? "12:00", breakEnd: own?.breakEnd ?? "13:00",
                    }
                }
                if (ignore) return
                setCustom(sched.custom)
                setRows(base)
                setSavedState(JSON.stringify({ custom: sched.custom, rows: base }))
                setTimeOff(sched.timeOff)
            })
            .catch(() => { if (!ignore) toast.error(tCommon("unexpectedError")) })
        return () => { ignore = true }
    }, [member.id, tCommon])

    async function save() {
        if (!rows) return
        setSaving(true)
        try {
            const days = ORDER.filter(d => rows[d].works).map(d => ({
                dayOfWeek: d, start: rows[d].start, end: rows[d].end,
                breakStart: rows[d].hasBreak ? rows[d].breakStart : null, breakEnd: rows[d].hasBreak ? rows[d].breakEnd : null,
            }))
            const res = await apiFetch(`/api/v1/team/members/${member.id}/schedule`, { method: "PUT", body: JSON.stringify({ custom, days }) })
            if (!res.ok) { toast.error(apiError(await res.json().catch(() => null), tCommon("unexpectedError"))); return }
            toast.success(t("saved", { name: member.name }))
            setSavedState(JSON.stringify({ custom, rows }))
        } catch {
            toast.error(tCommon("unexpectedError"))
        } finally {
            setSaving(false)
        }
    }

    async function addOff() {
        const body = { startsOn: off.startsOn, endsOn: off.endsOn || off.startsOn, note: off.note.trim() || null }
        const res = await apiFetch(`/api/v1/team/members/${member.id}/time-off`, { method: "POST", body: JSON.stringify(body) })
        const data = await res.json().catch(() => null)
        if (!res.ok) { toast.error(apiError(data, tCommon("unexpectedError"))); return }
        setTimeOff(prev => [...prev, data].sort((a, b) => a.startsOn.localeCompare(b.startsOn)))
        setOff({ startsOn: "", endsOn: "", note: "" })
    }

    async function removeOff(id: string) {
        const res = await apiFetch(`/api/v1/team/time-off/${id}`, { method: "DELETE" })
        if (!res.ok) { toast.error(tCommon("unexpectedError")); return }
        setTimeOff(prev => prev.filter(x => x.id !== id))
    }

    const dirty = !!rows && savedState !== "" && JSON.stringify({ custom, rows }) !== savedState
    const weekday = (d: number) => new Date(2026, 10, 29 + d).toLocaleDateString(locale, { weekday: "short" }) // Nov 29 2026 = Sunday
    const day = (iso: string) => new Date(iso + "T12:00:00").toLocaleDateString(locale, { day: "numeric", month: "short" })
    const set = (d: number, patch: Partial<Row>) => rows && setRows({ ...rows, [d]: { ...rows[d], ...patch } })

    return (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 backdrop-blur-sm sm:items-center sm:p-4" onClick={onClose}>
            <div ref={sheetRef} onClick={e => e.stopPropagation()} role="dialog" aria-modal="true"
                className="max-h-[90vh] w-full max-w-lg overflow-x-hidden overflow-y-auto rounded-t-2xl border border-border bg-surface shadow-2xl sm:rounded-2xl">
                <SheetHandle {...dragProps} />
                <div {...dragProps} className="flex items-start justify-between gap-3 border-b border-border px-6 pt-2 pb-4 sm:pt-5">
                    <div>
                        <h3 className="text-lg font-semibold text-foreground">{t("title", { name: member.name })}</h3>
                        <p className="text-sm text-foreground-muted">{t("description")}</p>
                    </div>
                    <button onClick={onClose} aria-label={tCommon("close")} className="hidden text-foreground-muted hover:text-foreground cursor-pointer sm:block"><X className="h-5 w-5" /></button>
                </div>

                <div role="tablist" className="mx-6 mt-4 flex rounded-lg bg-background p-1">
                        <button type="button" role="tab" aria-selected={tab === "hours"} onClick={() => setTab("hours")}
                            className={`flex-1 rounded-md px-3 py-1.5 text-sm font-medium transition-colors cursor-pointer ${tab === "hours" ? "bg-surface text-foreground shadow-sm" : "text-foreground-muted hover:text-foreground"}`}>
                            {t("tabHours")}
                        </button>
                        <button type="button" role="tab" aria-selected={tab === "off"} onClick={() => setTab("off")}
                            className={`flex-1 rounded-md px-3 py-1.5 text-sm font-medium transition-colors cursor-pointer ${tab === "off" ? "bg-surface text-foreground shadow-sm" : "text-foreground-muted hover:text-foreground"}`}>
                            {t("timeOffTitle")}
                        </button>
                </div>

                {tab === "hours" ? (
                    <>
                        <div className="space-y-5 px-6 py-5">
                    <label className="flex cursor-pointer items-start gap-3">
                        <input type="checkbox" className="mt-1 h-4 w-4 accent-primary" checked={custom} onChange={e => setCustom(e.target.checked)} />
                        <span>
                            <span className="block text-sm font-medium text-foreground">{t("custom")}</span>
                            <span className="block text-xs text-foreground-muted">{custom ? t("customHint") : t("businessHint")}</span>
                        </span>
                    </label>

                    {custom && rows && (
                        <ul className="space-y-2">
                            {ORDER.map(d => (
                                <li key={d} className="rounded-lg border border-border px-3 py-2">
                                    <div className="flex flex-wrap items-center gap-2">
                                        <label className="flex w-20 cursor-pointer items-center gap-2 text-sm font-medium capitalize text-foreground">
                                            <input type="checkbox" className="h-4 w-4 accent-primary" checked={rows[d].works} onChange={e => set(d, { works: e.target.checked })} />
                                            {weekday(d).replace(".", "")}
                                        </label>
                                        {rows[d].works ? (
                                            <>
                                                <input type="time" aria-label={t("start")} value={rows[d].start} onChange={e => set(d, { start: e.target.value })} className={small} />
                                                <span className="text-foreground-muted">–</span>
                                                <input type="time" aria-label={t("end")} value={rows[d].end} onChange={e => set(d, { end: e.target.value })} className={small} />
                                                <label className="ml-auto flex cursor-pointer items-center gap-1.5 text-xs text-foreground-muted">
                                                    <input type="checkbox" className="h-3.5 w-3.5 accent-primary" checked={rows[d].hasBreak} onChange={e => set(d, { hasBreak: e.target.checked })} />
                                                    {t("break")}
                                                </label>
                                            </>
                                        ) : <span className="text-sm text-foreground-muted">{t("dayOff")}</span>}
                                    </div>
                                    {rows[d].works && rows[d].hasBreak && (
                                        <div className="mt-2 flex items-center gap-2 pl-22 text-sm text-foreground-muted">
                                            {t("breakFrom")}
                                            <input type="time" aria-label={t("breakStart")} value={rows[d].breakStart} onChange={e => set(d, { breakStart: e.target.value })} className={small} />
                                            {t("breakTo")}
                                            <input type="time" aria-label={t("breakEnd")} value={rows[d].breakEnd} onChange={e => set(d, { breakEnd: e.target.value })} className={small} />
                                        </div>
                                    )}
                                </li>
                            ))}
                        </ul>
                    )}
                        </div>
                        {/* footer: only this tab needs saving */}
                        <div className="sticky bottom-0 flex items-center justify-between gap-3 border-t border-border bg-surface px-6 py-3">
                            <span className="text-xs text-foreground-muted">{dirty ? t("unsaved") : t("upToDate")}</span>
                            <button onClick={save} disabled={saving || !dirty} className={primaryButtonClass}>{saving ? tCommon("saving") : t("saveHours")}</button>
                        </div>
                    </>
                ) : (
                    <div className="px-6 py-5">
                    <div>
                        <p className="text-xs text-foreground-muted">{t("timeOffHint")}</p>
                        {timeOff.length > 0 && (
                            <ul className="mt-3 divide-y divide-border rounded-lg border border-border">
                                {timeOff.map(x => (
                                    <li key={x.id} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
                                        <span className="text-foreground">
                                            {x.startsOn === x.endsOn ? day(x.startsOn) : t("range", { from: day(x.startsOn), to: day(x.endsOn) })}
                                            {x.note && <span className="text-foreground-muted"> · {x.note}</span>}
                                        </span>
                                        <button onClick={() => removeOff(x.id)} aria-label={tCommon("delete")} className="rounded p-1 text-red-500 hover:bg-red-500/10 cursor-pointer"><Trash className="h-4 w-4" /></button>
                                    </li>
                                ))}
                            </ul>
                        )}
                        {/* dates side by side, reason and button full width (the dialog is narrow) */}
                        <div className="mt-3 space-y-2">
                            <div className="grid grid-cols-2 gap-2">
                                <label className="min-w-0 text-xs text-foreground-muted">{t("from")}
                                    <input type="date" value={off.startsOn} onChange={e => setOff({ ...off, startsOn: e.target.value })} className={`mt-1 ${inputClass} min-w-0 px-3`} />
                                </label>
                                <label className="min-w-0 text-xs text-foreground-muted">{t("to")}
                                    <input type="date" value={off.endsOn} min={off.startsOn} onChange={e => setOff({ ...off, endsOn: e.target.value })} className={`mt-1 ${inputClass} min-w-0 px-3`} />
                                </label>
                            </div>
                            <input placeholder={t("notePlaceholder")} aria-label={t("notePlaceholder")} maxLength={200} value={off.note} onChange={e => setOff({ ...off, note: e.target.value })} className={inputClass} />
                            <button onClick={addOff} disabled={!off.startsOn} className={`${secondaryButtonClass} w-full justify-center`}>{t("addOff")}</button>
                        </div>
                    </div>
                    </div>
                )}
            </div>
        </div>
    )
}
