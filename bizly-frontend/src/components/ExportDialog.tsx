'use client'

import { useEffect, useState } from "react"
import { useLocale, useTranslations } from "next-intl"
import { toast } from "sonner"
import { Download, X } from "lucide-react"
import { apiFetch } from "@/lib/api"
import { useApiError } from "@/lib/apiError"
import { downloadResponse } from "@/lib/download"

type Range = { start: string; end: string }

// local calendar dates as YYYY-MM-DD
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
const parse = (s: string) => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d) }
// inclusive day count; NaN for an invalid range
const daysIn = (r: Range) => {
    if (!r.start || !r.end) return NaN
    const diff = Math.round((parse(r.end).getTime() - parse(r.start).getTime()) / 86_400_000)
    return diff < 0 ? NaN : diff + 1
}

function presets(): Record<string, Range> {
    const now = new Date()
    const y = now.getFullYear(), m = now.getMonth()
    const monday = new Date(now)
    monday.setDate(now.getDate() - ((now.getDay() + 6) % 7))
    const sunday = new Date(monday)
    sunday.setDate(monday.getDate() + 6)
    return {
        thisWeek: { start: iso(monday), end: iso(sunday) },
        thisMonth: { start: iso(new Date(y, m, 1)), end: iso(new Date(y, m + 1, 0)) },
        lastMonth: { start: iso(new Date(y, m - 1, 1)), end: iso(new Date(y, m, 0)) },
        last3Months: { start: iso(new Date(y, m - 2, 1)), end: iso(new Date(y, m + 1, 0)) },
        thisYear: { start: iso(new Date(y, 0, 1)), end: iso(new Date(y, 11, 31)) },
    }
}

// Asks the period of a PDF export, within the plan's limit, then downloads it.
// kind "clients" also allows exporting every client (no period: registration date filter off).
export default function ExportDialog({ kind, initialRange, path, extraParams, fallbackName, onClose }: {
    kind: "appointments" | "clients"
    initialRange: Range
    path: string
    extraParams?: Record<string, string>
    fallbackName: string
    onClose: () => void
}) {
    const t = useTranslations("export")
    const tCommon = useTranslations("common")
    const locale = useLocale()
    const apiError = useApiError()

    const [maxDays, setMaxDays] = useState<number | null>(null)
    const [perDay, setPerDay] = useState<number | null>(null)
    const [isTrial, setIsTrial] = useState(false)
    const [range, setRange] = useState<Range>(initialRange)
    const [allClients, setAllClients] = useState(kind === "clients")
    const [isExporting, setIsExporting] = useState(false)

    useEffect(() => {
        let ignore = false
        apiFetch("/api/v1/subscription")
            .then(res => (res.ok ? res.json() : null))
            .then(data => {
                if (ignore) return
                setMaxDays(data?.export_limits?.max_days ?? 31)
                setPerDay(data?.export_limits?.per_day ?? null)
                setIsTrial(data?.status === "TRIALING")
            })
            .catch(() => { if (!ignore) setMaxDays(31) })
        return () => { ignore = true }
    }, [])

    const usesRange = kind === "appointments" || !allClients
    const days = daysIn(range)
    const tooLong = maxDays !== null && days > maxDays
    const invalid = usesRange && (Number.isNaN(days) || tooLong)
    const fmt = (s: string) => parse(s).toLocaleDateString(locale, { day: "numeric", month: "short", year: "numeric" })

    async function handleExport() {
        if (invalid) return
        setIsExporting(true)
        try {
            const params = new URLSearchParams(extraParams)
            if (usesRange) {
                params.set("start", range.start)
                params.set("end", range.end)
            }
            const res = await apiFetch(`${path}?${params}`)
            if (!res.ok) {
                toast.error(apiError(await res.json().catch(() => null), t("failed")))
                return
            }
            await downloadResponse(res, fallbackName)
            toast.success(t("done"))
            onClose()
        } catch {
            toast.error(tCommon("unexpectedError"))
        } finally {
            setIsExporting(false)
        }
    }

    const radio = "flex cursor-pointer items-center gap-2 text-sm text-foreground"
    const input = "w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none disabled:opacity-50"

    return (
        <div className="fixed inset-0 z-60 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
            <div role="dialog" aria-modal="true" aria-labelledby="export-title"
                className="w-full max-w-md space-y-4 rounded-2xl border border-border bg-surface p-6 shadow-2xl">
                <div className="flex items-start justify-between gap-4">
                    <h3 id="export-title" className="text-lg font-semibold text-foreground">{t(`title.${kind}`)}</h3>
                    <button onClick={onClose} aria-label={tCommon("close")} className="rounded-md p-1 text-foreground-muted hover:text-foreground cursor-pointer">
                        <X className="h-5 w-5" />
                    </button>
                </div>

                {kind === "clients" && (
                    <div className="space-y-2">
                        <label className={radio}>
                            <input type="radio" name="clients-scope" checked={allClients} onChange={() => setAllClients(true)} />
                            {t("allClients")}
                        </label>
                        <label className={radio}>
                            <input type="radio" name="clients-scope" checked={!allClients} onChange={() => setAllClients(false)} />
                            {t("registeredBetween")}
                        </label>
                    </div>
                )}

                {usesRange && (
                    <>
                        <div className="flex flex-wrap gap-2">
                            {Object.entries(presets()).map(([key, r]) => {
                                const over = maxDays !== null && daysIn(r) > maxDays
                                const active = r.start === range.start && r.end === range.end
                                return (
                                    <button key={key} type="button" disabled={over} onClick={() => setRange(r)}
                                        title={over ? t("presetOverLimit") : undefined}
                                        className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors cursor-pointer disabled:cursor-not-allowed disabled:opacity-40 ${active
                                            ? "border-primary bg-primary/10 text-primary"
                                            : "border-border text-foreground-muted hover:text-foreground"}`}>
                                        {t(`presets.${key}`)}
                                    </button>
                                )
                            })}
                        </div>
                        <div className="grid grid-cols-2 gap-3">
                            <label className="space-y-1 text-sm font-medium text-foreground">
                                <span>{t("from")}</span>
                                <input type="date" className={input} value={range.start} onChange={e => setRange({ ...range, start: e.target.value })} />
                            </label>
                            <label className="space-y-1 text-sm font-medium text-foreground">
                                <span>{t("to")}</span>
                                <input type="date" className={input} value={range.end} onChange={e => setRange({ ...range, end: e.target.value })} />
                            </label>
                        </div>
                        <p className={`text-xs ${tooLong || Number.isNaN(days) ? "text-red-500" : "text-foreground-muted"}`}>
                            {Number.isNaN(days)
                                ? t("invalid")
                                : tooLong
                                    ? t("tooLong", { max: maxDays ?? 0 })
                                    : `${t("selected", { days, from: fmt(range.start), to: fmt(range.end) })}${maxDays ? ` · ${t("limit", { days: maxDays })}` : ""}`}
                        </p>
                    </>
                )}

                <p className="text-xs text-foreground-muted">
                    {t(`hint.${kind}`)}
                    {perDay !== null && <> {t("perDay", { count: perDay })}</>}
                </p>
                <p className="rounded-lg border border-border px-3 py-2 text-xs text-foreground-muted">{t("responsibility")}</p>
                {isTrial && (
                    <p className="rounded-lg bg-primary/10 px-3 py-2 text-xs text-primary">{t("trialNote")}</p>
                )}

                <div className="flex justify-end gap-3">
                    <button onClick={onClose}
                        className="rounded-lg border border-border px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-background cursor-pointer">
                        {tCommon("cancel")}
                    </button>
                    <button onClick={handleExport} disabled={invalid || isExporting || maxDays === null}
                        className="flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer">
                        <Download className="h-4 w-4" />
                        {isExporting ? t("generating") : t("generate")}
                    </button>
                </div>
            </div>
        </div>
    )
}
