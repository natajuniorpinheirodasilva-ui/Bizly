'use client'

import { useEffect, useRef, useState } from "react"
import { useLocale, useTranslations } from "next-intl"
import { ChevronLeft, ChevronRight, Globe, Plus } from "lucide-react"
import type { Appointment, BusinessHour, Member } from "./types"
import { STATUS, isInactive } from "./types"
import { addDays, formatDay, fromMinutes, startOfWeek, toMinutes, weekday } from "./dates"

type Row = { kind: "apt"; apt: Appointment } | { kind: "free"; start: number; end: number }

/** Phone schedule: a day strip, professional chips and the day as a list (free gaps included for one professional). */
export default function MobileAgenda({ anchor, today, appointments, members, staff, hours, onDay, onStaff, onOpen, onCreate }: {
    anchor: string
    today: string
    appointments: Appointment[]
    members: Member[]
    staff: string // "ALL" or a member id
    hours: BusinessHour[]
    onDay: (date: string) => void
    onStaff: (id: string) => void
    onOpen: (apt: Appointment) => void
    onCreate: (date: string, time?: string) => void
}) {
    const t = useTranslations("schedule")
    const locale = useLocale()

    // the bottom day switcher only shows once the week strip has scrolled out of view (no scroll listener)
    const strip = useRef<HTMLDivElement>(null)
    const [stripVisible, setStripVisible] = useState(true)
    useEffect(() => {
        const el = strip.current
        if (!el) return
        const io = new IntersectionObserver(([entry]) => setStripVisible(entry.isIntersecting))
        io.observe(el)
        return () => io.disconnect()
    }, [])
    const weekStart = startOfWeek(anchor)
    const week = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i))

    const items = appointments
        .filter(a => a.date === anchor && (staff === "ALL" || a.staffId === staff))
        .sort((a, b) => toMinutes(a.time) - toMinutes(b.time))

    // free gaps only make sense for one professional within business hours
    const rows: Row[] = []
    const day = hours.find(h => h.dayOfWeek === weekday(anchor))
    if (staff !== "ALL" && day) {
        let cursor = toMinutes(day.startTime)
        const close = toMinutes(day.endTime)
        for (const apt of items) {
            const s = toMinutes(apt.time)
            if (!isInactive(apt.status) && s - cursor >= 30) rows.push({ kind: "free", start: cursor, end: s })
            rows.push({ kind: "apt", apt })
            if (!isInactive(apt.status)) cursor = Math.max(cursor, s + apt.duration)
        }
        if (close - cursor >= 30) rows.push({ kind: "free", start: cursor, end: close })
    } else {
        items.forEach(apt => rows.push({ kind: "apt", apt }))
    }

    const chip = (active: boolean) =>
        `shrink-0 rounded-full border px-3.5 py-1.5 text-sm font-medium transition-colors cursor-pointer ${active ? "border-primary bg-primary text-white" : "border-border bg-surface text-foreground"}`

    return (
        <div className="pb-24">
            {/* week strip */}
            <div ref={strip} className="flex items-center gap-1">
                <button onClick={() => onDay(addDays(anchor, -7))} aria-label={t("previous")} className="rounded-lg p-2 text-foreground-muted active:bg-surface-muted cursor-pointer">
                    <ChevronLeft className="h-5 w-5" />
                </button>
                <div className="grid flex-1 grid-cols-7 gap-1">
                    {week.map(d => {
                        const selected = d === anchor
                        const count = appointments.filter(a => a.date === d && !isInactive(a.status) && (staff === "ALL" || a.staffId === staff)).length
                        return (
                            <button key={d} onClick={() => onDay(d)} aria-pressed={selected}
                                className={`flex flex-col items-center rounded-xl py-1.5 transition-colors cursor-pointer ${selected ? "bg-primary text-white" : d === today ? "text-primary" : "text-foreground"}`}>
                                <span className={`text-[11px] capitalize ${selected ? "text-white/80" : "text-foreground-muted"}`}>{formatDay(d, { weekday: "short" }, locale).replace(".", "")}</span>
                                <span className="text-base font-semibold">{formatDay(d, { day: "numeric" }, locale)}</span>
                                <span className={`mt-0.5 h-1.5 w-1.5 rounded-full ${count ? (selected ? "bg-white" : "bg-primary") : "bg-transparent"}`} />
                            </button>
                        )
                    })}
                </div>
                <button onClick={() => onDay(addDays(anchor, 7))} aria-label={t("next")} className="rounded-lg p-2 text-foreground-muted active:bg-surface-muted cursor-pointer">
                    <ChevronRight className="h-5 w-5" />
                </button>
            </div>

            {/* professionals */}
            {members.length > 1 && (
                <div className="-mx-4 mt-3 flex gap-2 overflow-x-auto px-4 pb-1">
                    <button onClick={() => onStaff("ALL")} className={chip(staff === "ALL")}>{t("allStaff")}</button>
                    {members.map(m => <button key={m.id} onClick={() => onStaff(m.id)} className={chip(staff === m.id)}>{m.name.split(" ")[0]}</button>)}
                </div>
            )}

            <h2 className="mt-5 mb-2 text-sm font-semibold text-foreground first-letter:uppercase">
                {formatDay(anchor, { weekday: "long", day: "numeric", month: "long" }, locale)}
            </h2>

            {rows.length === 0 ? (
                <div className="rounded-xl border border-dashed border-border p-6 text-center">
                    <p className="text-sm text-foreground-muted">{t("mobile.empty")}</p>
                    <button onClick={() => onCreate(anchor)} className="mt-3 text-sm font-semibold text-primary cursor-pointer">{t("newAppointment")}</button>
                </div>
            ) : (
                <ul className="space-y-2">
                    {rows.map(row => row.kind === "free" ? (
                        <li key={`f${row.start}`}>
                            <button onClick={() => onCreate(anchor, fromMinutes(row.start))}
                                className="flex w-full items-center justify-between rounded-xl border border-dashed border-border px-4 py-3 text-sm text-foreground-muted active:bg-surface-muted cursor-pointer">
                                <span>{t("mobile.free", { start: fromMinutes(row.start), end: fromMinutes(row.end) })}</span>
                                <Plus className="h-4 w-4 text-primary" />
                            </button>
                        </li>
                    ) : (
                        <li key={row.apt.id}>
                            <button onClick={() => onOpen(row.apt)}
                                className={`flex w-full items-stretch gap-3 rounded-xl border border-border bg-surface p-3 text-left shadow-sm active:bg-surface-muted cursor-pointer ${isInactive(row.apt.status) ? "opacity-60" : ""}`}>
                                <span className="w-1 shrink-0 rounded-full" style={{ background: STATUS[row.apt.status].color }} />
                                <span className="w-12 shrink-0">
                                    <span className="block font-semibold tabular-nums text-foreground">{row.apt.time}</span>
                                    <span className="block text-xs tabular-nums text-foreground-muted">{row.apt.endTime}</span>
                                </span>
                                <span className="min-w-0 flex-1">
                                    <span className={`flex items-center gap-1.5 truncate font-semibold text-foreground ${isInactive(row.apt.status) ? "line-through" : ""}`}>
                                        <span className="truncate">{row.apt.clientName}</span>
                                        {row.apt.source === "ONLINE" && <Globe className="h-3.5 w-3.5 shrink-0 text-primary" aria-label={t("details.online")} />}
                                    </span>
                                    <span className="block truncate text-sm text-foreground-muted">
                                        {row.apt.serviceName}{staff === "ALL" && row.apt.staffName ? ` · ${row.apt.staffName.split(" ")[0]}` : ""}
                                    </span>
                                </span>
                                <span className="self-center text-xs text-foreground-muted">{t(`status.${row.apt.status}`)}</span>
                            </button>
                        </li>
                    ))}
                </ul>
            )}

            {/* day navigation at thumb reach, next to the "new" button */}
            <div inert={stripVisible} className={`fixed inset-x-0 bottom-6 z-40 flex justify-center pr-16 transition duration-200 ${stripVisible ? "pointer-events-none translate-y-4 opacity-0" : "opacity-100"}`}>
                <div className="flex items-center gap-1 rounded-full border border-border bg-surface p-1 shadow-lg">
                    <button onClick={() => onDay(addDays(anchor, -1))} aria-label={t("previous")} className="rounded-full p-2.5 text-foreground active:bg-surface-muted cursor-pointer">
                        <ChevronLeft className="h-5 w-5" />
                    </button>
                    <button onClick={() => onDay(today)} className={`min-w-24 px-1 text-center text-sm font-semibold first-letter:uppercase cursor-pointer ${anchor === today ? "text-primary" : "text-foreground"}`}>
                        {anchor === today ? t("today") : formatDay(anchor, { weekday: "short", day: "numeric" }, locale)}
                    </button>
                    <button onClick={() => onDay(addDays(anchor, 1))} aria-label={t("next")} className="rounded-full p-2.5 text-foreground active:bg-surface-muted cursor-pointer">
                        <ChevronRight className="h-5 w-5" />
                    </button>
                </div>
            </div>

            {/* floating "new" button */}
            <button onClick={() => onCreate(anchor)} aria-label={t("newAppointment")}
                className="fixed right-5 bottom-6 z-40 flex h-14 w-14 items-center justify-center rounded-full bg-primary text-white shadow-lg active:scale-95 cursor-pointer">
                <Plus className="h-6 w-6" />
            </button>
        </div>
    )
}
