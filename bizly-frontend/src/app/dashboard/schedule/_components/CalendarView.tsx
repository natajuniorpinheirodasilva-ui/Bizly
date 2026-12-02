'use client'

import { useEffect, useMemo, useRef, useState } from "react"
import { useTranslations } from "next-intl"
import type { Appointment, BusinessHour } from "./types"
import { STATUS, isInactive } from "./types"
import { fromMinutes, toKey, toMinutes, weekday } from "./dates"

// 96px per hour: a 15-minute appointment is 24px, enough for one readable line
const HOUR_PX = 96
const SLOT_MIN = 30

/** A column of the grid: one day (week of one professional) or one professional (a day of the team). */
export type Column = {
    key: string
    date: string
    staffId: string | null | "ALL" // null = appointments without a professional
    title: string
    subtitle?: string
    highlight?: boolean
}

type Placed = { apt: Appointment; start: number; end: number; lane: number; lanes: number }

/** Side-by-side lanes for overlapping appointments (cancelled ones can overlap active ones). */
function layoutColumn(items: Appointment[]): Placed[] {
    const sorted = [...items].sort((a, b) => toMinutes(a.time) - toMinutes(b.time))
    const placed: Placed[] = []
    let cluster: Placed[] = []
    let laneEnds: number[] = []
    let clusterEnd = -1

    const flush = () => {
        cluster.forEach(p => placed.push({ ...p, lanes: laneEnds.length }))
        cluster = []
        laneEnds = []
        clusterEnd = -1
    }

    for (const apt of sorted) {
        const start = toMinutes(apt.time)
        const end = start + apt.duration
        if (cluster.length && start >= clusterEnd) flush()
        let lane = laneEnds.findIndex(e => e <= start)
        if (lane === -1) {
            lane = laneEnds.length
            laneEnds.push(end)
        } else {
            laneEnds[lane] = end
        }
        cluster.push({ apt, start, end, lane, lanes: 1 })
        clusterEnd = Math.max(clusterEnd, end)
    }
    flush()
    return placed
}

export const inColumn = (a: Appointment, col: Column) =>
    a.date === col.date && (col.staffId === "ALL" || a.staffId === col.staffId)

const hatch = "repeating-linear-gradient(135deg, var(--surface-muted) 0 1px, transparent 1px 7px)"

export default function CalendarView({ columns, appointments, hours, onSlotClick, onAppointmentClick }: {
    columns: Column[]
    appointments: Appointment[]
    hours: BusinessHour[]
    onSlotClick: (col: Column, time: string) => void
    onAppointmentClick: (apt: Appointment) => void
}) {
    const t = useTranslations("schedule")
    const scroller = useRef<HTMLDivElement>(null)
    const [now, setNow] = useState(() => new Date())
    useEffect(() => {
        const id = setInterval(() => setNow(new Date()), 60_000)
        return () => clearInterval(id)
    }, [])
    const today = toKey(now)
    const nowMinutes = now.getHours() * 60 + now.getMinutes()

    // visible hours: business hours + whatever appointments exist, at least 08–19
    const { startHour, endHour } = useMemo(() => {
        let s = 8, e = 19
        for (const h of hours) {
            s = Math.min(s, Math.floor(toMinutes(h.startTime) / 60))
            e = Math.max(e, Math.ceil(toMinutes(h.endTime) / 60))
        }
        for (const a of appointments) {
            s = Math.min(s, Math.floor(toMinutes(a.time) / 60))
            e = Math.max(e, Math.ceil((toMinutes(a.time) + a.duration) / 60))
        }
        return { startHour: Math.max(0, s), endHour: Math.min(24, e) }
    }, [hours, appointments])

    const placed = useMemo(
        () => new Map(columns.map(c => [c.key, layoutColumn(appointments.filter(a => inColumn(a, c)))])),
        [columns, appointments],
    )

    const y = (minutes: number) => ((minutes - startHour * 60) / 60) * HOUR_PX
    const totalHeight = (endHour - startHour) * HOUR_PX
    const hourList = Array.from({ length: endHour - startHour }, (_, i) => startHour + i)
    const showsToday = columns.some(c => c.date === today)

    // open scrolled to "now" (today) or to the first appointment
    useEffect(() => {
        const el = scroller.current
        if (!el) return
        const first = appointments.length ? Math.min(...appointments.map(a => toMinutes(a.time))) : startHour * 60
        const target = showsToday ? nowMinutes - 60 : first - 30
        el.scrollTop = Math.max(0, y(target))
        // only when the visible period changes
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [columns.map(c => c.key).join(), showsToday])

    function handleColumnClick(col: Column, e: React.MouseEvent<HTMLDivElement>) {
        const rect = e.currentTarget.getBoundingClientRect()
        const minutes = startHour * 60 + Math.floor(((e.clientY - rect.top) / HOUR_PX) * (60 / SLOT_MIN)) * SLOT_MIN
        onSlotClick(col, fromMinutes(Math.min(minutes, 23 * 60 + 30)))
    }

    function closedRanges(date: string): [number, number][] {
        if (hours.length === 0) return []
        const row = hours.find(h => h.dayOfWeek === weekday(date))
        const from = startHour * 60, to = endHour * 60
        if (!row) return [[from, to]]
        return [[from, toMinutes(row.startTime)], [toMinutes(row.endTime), to]].filter(([a, b]) => b > a) as [number, number][]
    }

    const gridCols = `56px repeat(${columns.length}, minmax(150px, 1fr))`

    return (
        <div ref={scroller} className="max-h-[calc(100vh-15rem)] min-h-112 overflow-auto rounded-xl border border-border bg-surface shadow-sm">
            <div style={{ minWidth: 56 + columns.length * 150 }}>
                {/* column headers stay visible while scrolling */}
                <div className="sticky top-0 z-30 grid border-b border-border bg-surface" style={{ gridTemplateColumns: gridCols }}>
                    <div className="sticky left-0 z-10 bg-surface" />
                    {columns.map(col => (
                        <div key={col.key} className="border-l border-border px-3 py-2.5">
                            <p className={`truncate text-sm font-semibold ${col.highlight ? "text-primary" : "text-foreground"}`}>{col.title}</p>
                            <p className="h-4 truncate text-xs text-foreground-muted">{col.subtitle}</p>
                        </div>
                    ))}
                </div>

                <div className="relative grid" style={{ gridTemplateColumns: gridCols }}>
                    {/* hour gutter, fixed on horizontal scroll */}
                    <div className="sticky left-0 z-20 bg-surface" style={{ height: totalHeight }}>
                        {hourList.map(h => (
                            <span key={h} className="absolute right-2 -translate-y-1/2 text-xs tabular-nums text-foreground-muted" style={{ top: (h - startHour) * HOUR_PX }}>
                                {h === startHour ? "" : `${String(h).padStart(2, "0")}:00`}
                            </span>
                        ))}
                    </div>

                    {columns.map(col => (
                        <div key={col.key} onClick={e => handleColumnClick(col, e)} title={t("calendar.clickToBook")}
                            className="group/col relative cursor-pointer border-l border-border hover:bg-primary/2" style={{ height: totalHeight }}>
                            {hourList.map(h => (
                                <div key={h} className="pointer-events-none absolute inset-x-0 border-t border-border/60" style={{ top: (h - startHour) * HOUR_PX }} />
                            ))}
                            {hourList.map(h => (
                                <div key={`h${h}`} className="pointer-events-none absolute inset-x-0 border-t border-dashed border-border/30" style={{ top: (h - startHour) * HOUR_PX + HOUR_PX / 2 }} />
                            ))}
                            {closedRanges(col.date).map(([a, b]) => (
                                <div key={`${a}-${b}`} className="pointer-events-none absolute inset-x-0 bg-background/60" style={{ top: y(a), height: y(b) - y(a), backgroundImage: hatch }} />
                            ))}
                            {col.date === today && nowMinutes >= startHour * 60 && nowMinutes <= endHour * 60 && (
                                <div className="pointer-events-none absolute inset-x-0 z-20 flex items-center" style={{ top: y(nowMinutes) }}>
                                    <span className="-ml-1 h-2 w-2 rounded-full bg-red-500" />
                                    <span className="h-px flex-1 bg-red-500" />
                                </div>
                            )}

                            {(placed.get(col.key) ?? []).map(({ apt, start, end, lane, lanes }) => {
                                const meta = STATUS[apt.status]
                                // exact height: a card never covers the next appointment
                                const height = y(end) - y(start)
                                const tiny = height < 34
                                const compact = height < 56
                                const inactive = isInactive(apt.status)
                                const past = apt.date < today || (apt.date === today && end < nowMinutes)
                                return (
                                    <button
                                        key={apt.id}
                                        onClick={e => { e.stopPropagation(); onAppointmentClick(apt) }}
                                        title={[apt.clientName, `${apt.time}–${apt.endTime}`, apt.serviceName, apt.staffName, t(`status.${apt.status}`)].filter(Boolean).join(" · ")}
                                        className={`absolute z-10 overflow-hidden rounded-lg px-2.5 text-left ${tiny ? "flex items-center py-0" : "py-1.5"} shadow-sm transition hover:z-20 hover:shadow-md hover:brightness-[0.97] focus-visible:z-20 focus-visible:outline-2 focus-visible:outline-primary cursor-pointer ${inactive ? "opacity-55" : past ? "opacity-75" : ""}`}
                                        style={{
                                            top: y(start) + 1,
                                            height: height - 2,
                                            left: `calc(${(lane / lanes) * 100}% + 3px)`,
                                            width: `calc(${100 / lanes}% - 6px)`,
                                            background: `color-mix(in oklab, ${meta.color} 13%, var(--surface))`,
                                            borderLeft: `4px solid ${meta.color}`,
                                        }}
                                    >
                                        <p className={`truncate font-semibold text-foreground ${tiny ? "text-xs" : "text-[13px]"} ${inactive ? "line-through" : ""}`}>
                                            <span className="mr-1.5 font-medium tabular-nums text-foreground-muted">{apt.time}</span>
                                            {apt.clientName}
                                        </p>
                                        {!compact && (
                                            <p className="truncate text-xs text-foreground-muted">
                                                {apt.serviceName}{inactive ? ` · ${t(`status.${apt.status}`)}` : col.staffId === "ALL" && apt.staffName ? ` · ${apt.staffName}` : ""}
                                            </p>
                                        )}
                                    </button>
                                )
                            })}
                        </div>
                    ))}
                </div>
            </div>
        </div>
    )
}
