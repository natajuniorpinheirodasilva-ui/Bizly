'use client'

import { useLocale, useTranslations } from "next-intl"
import type { Appointment, BusinessHour } from "./types"
import { isInactive } from "./types"
import { formatDay, toMinutes, weekday } from "./dates"

/** The team's week at a glance: one card per day; clicking opens that day with a column per professional. */
export default function WeekSummary({ days, appointments, hours, staffCount, today, showMoney, money, onOpenDay }: {
    days: string[]
    appointments: Appointment[]
    hours: BusinessHour[]
    staffCount: number
    today: string
    showMoney: boolean
    money: (v: number) => string
    onOpenDay: (date: string) => void
}) {
    const t = useTranslations("schedule.week")
    const locale = useLocale()

    return (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7">
            {days.map(day => {
                const items = appointments.filter(a => a.date === day && !isInactive(a.status))
                const row = hours.find(h => h.dayOfWeek === weekday(day))
                const closed = hours.length > 0 && !row
                // capacity = open minutes × professionals; booked = minutes of active appointments
                const open = row ? toMinutes(row.endTime) - toMinutes(row.startTime) : 0
                const capacity = open * Math.max(1, staffCount)
                const booked = items.reduce((s, a) => s + a.duration, 0)
                const pct = capacity > 0 ? Math.min(100, Math.round((booked / capacity) * 100)) : 0
                const expected = items.reduce((s, a) => s + a.price, 0)
                const isToday = day === today
                return (
                    <button key={day} type="button" onClick={() => onOpenDay(day)}
                        className={`group flex flex-col rounded-xl border bg-surface p-4 text-left shadow-sm transition hover:-translate-y-0.5 hover:border-primary hover:shadow-md focus-visible:outline-2 focus-visible:outline-primary cursor-pointer ${isToday ? "border-primary" : "border-border"} ${closed ? "opacity-60" : ""}`}>
                        <span className="block text-sm text-foreground-muted first-letter:uppercase">{formatDay(day, { weekday: "long" }, locale)}</span>
                        <span className={`font-display text-3xl font-bold ${isToday ? "text-primary" : "text-foreground"}`}>{formatDay(day, { day: "numeric" }, locale)}</span>
                        {closed ? (
                            <span className="mt-4 text-sm text-foreground-muted">{t("closed")}</span>
                        ) : (
                            <>
                                <span className="mt-4 text-sm font-semibold text-foreground">{t("count", { count: items.length })}</span>
                                {showMoney && <span className="text-sm text-foreground-muted">{money(expected)}</span>}
                                {capacity > 0 && (
                                    <span className="mt-3 block">
                                        <span className="block h-1.5 overflow-hidden rounded-full bg-surface-muted">
                                            <span className="block h-full rounded-full bg-primary" style={{ width: `${pct}%` }} />
                                        </span>
                                        <span className="mt-1 block text-xs text-foreground-muted">{t("occupancy", { percent: pct })}</span>
                                    </span>
                                )}
                            </>
                        )}
                        <span className="mt-3 text-xs font-medium text-primary opacity-0 transition-opacity group-hover:opacity-100">{t("open")}</span>
                    </button>
                )
            })}
        </div>
    )
}
