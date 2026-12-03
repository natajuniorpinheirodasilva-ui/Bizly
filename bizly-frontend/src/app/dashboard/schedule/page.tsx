'use client'

import { use, useCallback, useEffect, useMemo, useState } from "react"
import { toast } from "sonner"
import { useLocale, useTranslations } from "next-intl"
import { CalendarDays, ChevronLeft, ChevronRight, Download, List, Plus, Search } from "lucide-react"
import { apiFetch } from "@/lib/api"
import { useApiError } from "@/lib/apiError"
import ExportDialog from "@/components/ExportDialog"
import { useSession } from "@/components/Session"
import { usePermissions } from "@/lib/usePermissions"
import type { Appointment, AppointmentStatus, BusinessHour, Client, Member, Service } from "./_components/types"
import { STATUS_ORDER, isInactive } from "./_components/types"
import {
    addDays, addMonths, daysBetween, endOfMonth, formatDay, fromMinutes, startOfMonth, startOfWeek, toKey, useMounted,
} from "./_components/dates"
import CalendarView, { type Column, inColumn } from "./_components/CalendarView"
import WeekSummary from "./_components/WeekSummary"
import MobileAgenda from "./_components/MobileAgenda"
import ListView from "./_components/ListView"
import AppointmentDetails from "./_components/AppointmentDetails"
import AppointmentForm, { type FormInitial } from "./_components/AppointmentForm"

type View = "calendar" | "list"
type Range = "day" | "week" | "month"

const VIEW_RANGES: Record<View, Range[]> = { calendar: ["day", "week"], list: ["week", "month"] }

// the client picker searches locally among the most recent clients
const CLIENTS_FOR_PICKER = 100

function computeRange(range: Range, anchor: string): [string, string] {
    if (range === "day") return [anchor, anchor]
    if (range === "week") {
        const start = startOfWeek(anchor)
        return [start, addDays(start, 6)]
    }
    return [startOfMonth(anchor), endOfMonth(anchor)]
}

function rangeLabel(range: Range, start: string, end: string, locale: string) {
    if (range === "day") return formatDay(start, { weekday: "long", month: "long", day: "numeric", year: "numeric" }, locale)
    if (range === "month") return formatDay(start, { month: "long", year: "numeric" }, locale)
    const sameMonth = start.slice(0, 7) === end.slice(0, 7)
    const from = formatDay(start, { month: "short", day: "numeric" }, locale)
    const to = formatDay(end, sameMonth ? { day: "numeric" } : { month: "short", day: "numeric" }, locale)
    return `${from} – ${to}, ${end.slice(0, 4)}`
}

function nextSlot() {
    const now = new Date()
    const minutes = Math.ceil((now.getHours() * 60 + now.getMinutes()) / 30) * 30
    return minutes >= 24 * 60 ? "09:00" : fromMinutes(minutes)
}

const DATE_PARAM = /^\d{4}-\d{2}-\d{2}$/

export default function SchedulePage({ searchParams }: { searchParams: Promise<{ date?: string | string[] }> }) {
    // ?date=YYYY-MM-DD (from a notification) opens on that day
    const { date } = use(searchParams)
    const linkedDate = typeof date === "string" && DATE_PARAM.test(date) ? date : null
    const t = useTranslations("schedule")
    const tCommon = useTranslations("common")
    const locale = useLocale()
    const apiError = useApiError()
    const { me, isManager } = useSession()
    const mounted = useMounted()

    const [view, setView] = useState<View>("calendar")
    const [range, setRange] = useState<Range>("week")
    const [anchor, setAnchor] = useState(() => linkedDate ?? toKey(new Date()))
    const [shownDate, setShownDate] = useState(linkedDate)
    if (linkedDate !== shownDate) { // another notification tapped while the agenda is open
        setShownDate(linkedDate)
        if (linkedDate) setAnchor(linkedDate)
    }
    const [start, end] = computeRange(range, anchor)
    const rangeKey = `${start}_${end}`

    // appointments for the visible range; "loading" = we don't have this range yet
    const [loaded, setLoaded] = useState<{ key: string; items: Appointment[] } | null>(null)
    const [reloadKey, setReloadKey] = useState(0)
    const isLoading = loaded?.key !== rangeKey

    const [clients, setClients] = useState<Client[]>([])
    const [services, setServices] = useState<Service[]>([])
    const [members, setMembers] = useState<Member[]>([])
    const [currentUserId, setCurrentUserId] = useState<string | null>(null)
    const [hours, setHours] = useState<BusinessHour[]>([])
    const [company, setCompany] = useState({ currency: "BRL", defaultDuration: 60 })

    const [search, setSearch] = useState("")
    const [statusFilter, setStatusFilter] = useState<AppointmentStatus | "ALL">("ALL")
    // null = not chosen yet: defaults to the logged-in professional (see "staff" below)
    const [staffFilter, setStaffFilter] = useState<string | null>(null)
    // professional of the slot clicked to create an appointment
    const [formStaff, setFormStaff] = useState<string | null>(null)

    const [form, setForm] = useState<FormInitial | null>(null)
    const [selected, setSelected] = useState<Appointment | null>(null)
    const [toDelete, setToDelete] = useState<Appointment | null>(null)
    const [exportOpen, setExportOpen] = useState(false)
    // a professional about to change someone else's appointment: ask first
    const [pending, setPending] = useState<
        { apt: Appointment; action: "status"; status: AppointmentStatus } | { apt: Appointment; action: "edit" } | null
    >(null)

    // reference data, loaded once
    useEffect(() => {
        let ignore = false
        async function loadReference() {
            try {
                const [c, s, m, me, h, co] = await Promise.all([
                    apiFetch(`/api/v1/clients?limit=${CLIENTS_FOR_PICKER}`),
                    apiFetch("/api/v1/services"),
                    apiFetch("/api/v1/members"),
                    apiFetch("/api/v1/auth/me"),
                    apiFetch("/api/v1/settings/hours"),
                    apiFetch("/api/v1/settings/company"),
                ])
                if (ignore) return
                if (c.ok) setClients((await c.json()).items)
                if (s.ok) setServices(await s.json())
                if (m.ok) setMembers(await m.json())
                if (me.ok) setCurrentUserId((await me.json()).id)
                if (h.ok) setHours(await h.json())
                if (co.ok) {
                    const data = await co.json()
                    setCompany({ currency: data.currency, defaultDuration: data.defaultDuration })
                }
            } catch {
                if (!ignore) toast.error(t("referenceFailed"))
            }
        }
        loadReference()
        return () => { ignore = true }
    }, [t])

    // appointments for the current range
    useEffect(() => {
        let ignore = false
        async function loadAppointments() {
            try {
                const res = await apiFetch(`/api/v1/appointments?start=${start}&end=${end}`)
                const data = await res.json()
                if (ignore) return
                if (!res.ok) {
                    toast.error(apiError(data, t("loadFailed")))
                    setLoaded({ key: `${start}_${end}`, items: [] })
                    return
                }
                setLoaded({ key: `${start}_${end}`, items: data })
            } catch {
                if (!ignore) toast.error(t("loadFailed"))
            }
        }
        loadAppointments()
        return () => { ignore = true }
        // apiError/t only change with the language, which reloads the page
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [start, end, reloadKey])

    const money = useMemo(() => {
        const f = new Intl.NumberFormat(locale, { style: "currency", currency: company.currency })
        return (v: number) => f.format(v)
    }, [company.currency, locale])

    const appointments = useMemo(() => (isLoading ? [] : loaded?.items ?? []), [isLoading, loaded])

    // everyone starts on their own schedule; "Todos" (or another professional) is one click away
    const myId = me?.id ?? currentUserId
    const staff = staffFilter ?? (myId && members.length > 1 && members.some(m => m.id === myId) ? myId : "ALL")

    // the professional filter applies to both views; search and status only to the list
    const visible = useMemo(
        () => (staff === "ALL" ? appointments : appointments.filter(a => a.staffId === staff)),
        [appointments, staff],
    )

    const filtered = useMemo(() => {
        const q = search.trim().toLowerCase()
        return visible.filter(a =>
            (statusFilter === "ALL" || a.status === statusFilter) &&
            (!q || a.clientName.toLowerCase().includes(q) || a.serviceName.toLowerCase().includes(q))
        )
    }, [visible, search, statusFilter])

    const summary = useMemo(() => {
        const active = visible.filter(a => !isInactive(a.status))
        return {
            count: active.length,
            expected: active.filter(a => a.status !== "COMPLETED").reduce((s, a) => s + a.price, 0),
            completed: active.filter(a => a.status === "COMPLETED").reduce((s, a) => s + a.price, 0),
        }
    }, [visible])

    const replaceLocal = useCallback((apt: Appointment) => {
        setLoaded(prev => prev && { ...prev, items: prev.items.map(a => (a.id === apt.id ? apt : a)) })
        setSelected(s => (s?.id === apt.id ? apt : s))
    }, [])

    function changeView(next: View) {
        setView(next)
        if (!VIEW_RANGES[next].includes(range)) setRange(next === "calendar" ? "week" : "month")
    }

    function move(direction: -1 | 1) {
        if (range === "day") setAnchor(a => addDays(a, direction))
        else if (range === "week") setAnchor(a => addDays(a, 7 * direction))
        else setAnchor(a => addMonths(a, direction))
    }

    async function changeStatus(apt: Appointment, status: AppointmentStatus) {
        try {
            const res = await apiFetch(`/api/v1/appointments/${apt.id}/status`, {
                method: "PATCH",
                body: JSON.stringify({ status }),
            })
            const data = await res.json()
            if (!res.ok) {
                toast.error(apiError(data, tCommon("unexpectedError")))
                return
            }
            replaceLocal(data)
            toast.success(t("statusChanged", { name: apt.clientName, status: t(`status.${status}`).toLowerCase() }))
        } catch {
            toast.error(tCommon("unexpectedError"))
        }
    }

    // Staff see and may change everyone's appointments, but acting on a colleague's needs a confirmation.
    // Owner/admins manage the whole schedule, so they aren't asked. This is a UX guard, not a permission.
    const isSomeoneElses = (apt: Appointment) => {
        const myId = me?.id ?? currentUserId
        return !isManager && !!apt.staffId && !!myId && apt.staffId !== myId
    }

    // the owner can lock professionals to their own appointments (the API refuses the rest too)
    const perms = usePermissions()
    const lockedToOwn = !isManager && perms?.staffEditOthers === false
    const blocked = (apt: Appointment) => {
        if (lockedToOwn && (isSomeoneElses(apt) || !apt.staffId)) {
            toast.error(t("notYours"))
            return true
        }
        return false
    }

    function requestStatus(apt: Appointment, status: AppointmentStatus) {
        if (blocked(apt)) return
        if (isSomeoneElses(apt)) setPending({ apt, action: "status", status })
        else changeStatus(apt, status)
    }

    function requestEdit(apt: Appointment) {
        if (blocked(apt)) return
        setSelected(null)
        if (isSomeoneElses(apt)) setPending({ apt, action: "edit" })
        else setForm({ kind: "edit", appointment: apt })
    }

    function confirmPending() {
        const p = pending
        setPending(null)
        if (!p) return
        if (p.action === "status") changeStatus(p.apt, p.status)
        else setForm({ kind: "edit", appointment: p.apt })
    }

    async function confirmDelete() {
        const apt = toDelete
        setToDelete(null)
        if (!apt) return
        try {
            const res = await apiFetch(`/api/v1/appointments/${apt.id}`, { method: "DELETE" })
            if (!res.ok) {
                toast.error(apiError(await res.json().catch(() => null), tCommon("unexpectedError")))
                return
            }
            setLoaded(prev => prev && { ...prev, items: prev.items.filter(a => a.id !== apt.id) })
            setSelected(null)
            toast.success(t("deleted"))
        } catch {
            toast.error(tCommon("unexpectedError"))
        }
    }

    function exportPdf() {
        setExportOpen(true)
    }

    const today = mounted ? toKey(new Date()) : ""
    const days = daysBetween(start, end)
    // desktop grid columns: a day of the team (one per professional) or a week of one professional
    const columns: Column[] = range === "day"
        ? (staff === "ALL"
            ? [
                ...members.map(m => ({ key: m.id, date: start, staffId: m.id, title: m.name, highlight: m.id === myId })),
                ...(appointments.some(a => a.date === start && !a.staffId) ? [{ key: "none", date: start, staffId: null, title: t("noStaff") }] : []),
            ]
            : [{ key: start, date: start, staffId: staff, title: formatDay(start, { weekday: "long", day: "numeric", month: "long" }, locale), highlight: start === today }])
        : days.map(d => ({ key: d, date: d, staffId: staff, title: formatDay(d, { weekday: "short", day: "numeric" }, locale), highlight: d === today }))
    for (const c of columns) {
        const n = appointments.filter(a => inColumn(a, c) && !isInactive(a.status)).length
        c.subtitle = n ? t("dayCount", { count: n }) : ""
    }
    const bold = (chunks: React.ReactNode) => <span className="font-medium text-foreground">{chunks}</span>

    return (
        <main className="space-y-5">
            <header className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                    <h1 className="text-2xl font-bold tracking-tight text-foreground">{t("title")}</h1>
                    <p className="mt-1 text-sm text-foreground-muted">{t("subtitle")}</p>
                </div>
                <div className="flex items-center gap-3">
                    <button onClick={exportPdf}
                        className="flex items-center justify-center gap-2 rounded-lg border border-border bg-surface px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-background active:scale-95 cursor-pointer">
                        <Download className="h-4 w-4" />
                        {t("exportPdf")}
                    </button>
                    <button onClick={() => { setFormStaff(null); setForm({ kind: "create", date: anchor < today ? today : anchor, time: nextSlot() }) }}
                        className="hidden md:flex items-center justify-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-primary-hover active:scale-95 cursor-pointer">
                        <Plus className="h-4 w-4" />
                        {t("newAppointment")}
                    </button>
                </div>
            </header>

            {/* toolbar */}
            <div className="hidden flex-col gap-3 rounded-xl border border-border bg-surface p-2 shadow-sm md:flex lg:flex-row lg:items-center lg:justify-between">
                <div className="flex flex-wrap items-center gap-2">
                    <div role="radiogroup" aria-label={t("viewLabel")} className="flex rounded-lg bg-background p-1">
                        {([["calendar", CalendarDays], ["list", List]] as const).map(([v, Icon]) => (
                            <button key={v} role="radio" aria-checked={view === v} onClick={() => changeView(v)}
                                className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium transition-colors cursor-pointer ${view === v ? "bg-surface text-foreground shadow-sm" : "text-foreground-muted hover:text-foreground"}`}>
                                <Icon className="h-4 w-4" /> {t(`views.${v}`)}
                            </button>
                        ))}
                    </div>

                    <div role="radiogroup" aria-label={t("rangeLabel")} className="flex rounded-lg bg-background p-1">
                        {VIEW_RANGES[view].map(r => (
                            <button key={r} role="radio" aria-checked={range === r} onClick={() => setRange(r)}
                                className={`rounded-md px-3 py-1.5 text-sm font-medium transition-colors cursor-pointer ${range === r ? "bg-surface text-foreground shadow-sm" : "text-foreground-muted hover:text-foreground"}`}>
                                {t(`ranges.${r}`)}
                            </button>
                        ))}
                    </div>

                    <div className="flex items-center gap-1">
                        <button onClick={() => move(-1)} aria-label={t("previous")} className="rounded-md p-2 text-foreground-muted transition-colors hover:bg-background hover:text-foreground cursor-pointer">
                            <ChevronLeft className="h-4 w-4" />
                        </button>
                        <button onClick={() => setAnchor(toKey(new Date()))}
                            className="rounded-md border border-border px-3 py-1.5 text-sm font-medium text-foreground transition-colors hover:bg-background cursor-pointer">
                            {t("today")}
                        </button>
                        <button onClick={() => move(1)} aria-label={t("next")} className="rounded-md p-2 text-foreground-muted transition-colors hover:bg-background hover:text-foreground cursor-pointer">
                            <ChevronRight className="h-4 w-4" />
                        </button>
                    </div>

                    <h2 className="px-1 text-sm font-semibold text-foreground first-letter:uppercase">{mounted ? rangeLabel(range, start, end, locale) : ""}</h2>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                    {members.length > 1 && (
                        <select value={staff} onChange={e => setStaffFilter(e.target.value)}
                            aria-label={t("staffFilterLabel")}
                            className="rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none">
                            <option value="ALL">{t("allStaff")}</option>
                            {members.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
                        </select>
                    )}
                    {view === "list" && (
                        <>
                            <div className="relative">
                                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-foreground-muted" />
                                <input value={search} onChange={e => setSearch(e.target.value)} placeholder={t("searchPlaceholder")}
                                    aria-label={t("searchLabel")}
                                    className="w-56 rounded-lg border border-border bg-background py-2 pl-9 pr-3 text-sm text-foreground placeholder:text-foreground-muted focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary" />
                            </div>
                            <select value={statusFilter} onChange={e => setStatusFilter(e.target.value as AppointmentStatus | "ALL")}
                                aria-label={t("statusFilterLabel")}
                                className="rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none">
                                <option value="ALL">{t("allStatuses")}</option>
                                {STATUS_ORDER.map(s => <option key={s} value={s}>{t(`status.${s}`)}</option>)}
                            </select>
                        </>
                    )}
                </div>
            </div>

            {/* period summary */}
            {!isLoading && (
                <p className="hidden px-1 text-sm text-foreground-muted md:block">
                    {/* revenue totals are for owner/admins; staff see only the count */}
                    {isManager
                        ? t.rich("summary", {
                            count: summary.count,
                            completed: money(summary.completed),
                            expected: money(summary.expected),
                            b: bold,
                        })
                        : t.rich("summaryCount", { count: summary.count, b: bold })}
                </p>
            )}

            {!mounted || isLoading ? (
                <div className="h-120 animate-pulse rounded-xl border border-border bg-surface" />
            ) : (
                <div className="md:hidden">
                    <MobileAgenda
                        anchor={anchor}
                        today={today}
                        appointments={appointments}
                        members={members}
                        staff={staff}
                        hours={hours}
                        onDay={setAnchor}
                        onStaff={setStaffFilter}
                        onOpen={setSelected}
                        onCreate={(date, time) => {
                            setFormStaff(staff !== "ALL" ? staff : null)
                            setForm({ kind: "create", date, time: time ?? (date === today ? nextSlot() : "09:00") })
                        }}
                    />
                </div>
            )}

            {!mounted || isLoading ? null : view === "calendar" ? (
                <div className="hidden md:block">
                    {range === "week" && staff === "ALL" ? (
                        <WeekSummary
                            days={days}
                            appointments={appointments}
                            hours={hours}
                            staffCount={members.length}
                            today={today}
                            showMoney={isManager}
                            money={money}
                            onOpenDay={d => { setAnchor(d); setRange("day") }}
                        />
                    ) : (
                        <CalendarView
                            columns={columns}
                            appointments={visible}
                            hours={hours}
                            onSlotClick={(col, time) => {
                                const myId = me?.id ?? currentUserId
                                if (lockedToOwn && col.staffId !== myId && col.staffId !== "ALL") {
                                    toast.error(t("notYours"))
                                    return
                                }
                                setFormStaff(col.staffId && col.staffId !== "ALL" ? col.staffId : null)
                                setForm({ kind: "create", date: col.date, time })
                            }}
                            onAppointmentClick={setSelected}
                        />
                    )}
                </div>
            ) : (
                <div className="hidden md:block"><ListView
                    appointments={filtered}
                    money={money}
                    onOpen={setSelected}
                    onEdit={requestEdit}
                    onStatus={requestStatus}
                    onDelete={apt => { if (!blocked(apt)) setToDelete(apt) }}
                /></div>
            )}

            {selected && (
                <AppointmentDetails
                    apt={selected}
                    money={money}
                    onClose={() => setSelected(null)}
                    onEdit={() => requestEdit(selected)}
                    onStatus={s => requestStatus(selected, s)}
                    onDelete={() => { if (!blocked(selected)) setToDelete(selected) }}
                />
            )}

            {form && (
                <AppointmentForm
                    // remount per target so the form state starts fresh
                    key={form.kind === "edit" ? form.appointment.id : `${form.date}-${form.time}`}
                    initial={form}
                    clients={clients}
                    services={services}
                    members={members}
                    currentUserId={formStaff ?? (staff !== "ALL" ? staff : currentUserId)}
                    hours={hours}
                    defaultDuration={company.defaultDuration}
                    currency={company.currency}
                    money={money}
                    onClose={() => setForm(null)}
                    onClientCreated={c => setClients(prev => [c, ...prev])}
                    onSaved={apt => {
                        setForm(null)
                        // jump to the appointment if it was booked outside the visible range
                        if (apt.date < start || apt.date > end) setAnchor(apt.date)
                        else setReloadKey(k => k + 1)
                    }}
                />
            )}

            {toDelete && (
                <div className="fixed inset-0 z-60 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
                    <div role="alertdialog" aria-modal="true" className="w-full max-w-md rounded-2xl border border-border bg-surface p-6 shadow-2xl">
                        <h3 className="text-lg font-semibold text-foreground">{t("deleteDialog.title")}</h3>
                        <p className="mt-2 text-sm text-foreground-muted">
                            {t("deleteDialog.body", {
                                name: toDelete.clientName,
                                date: formatDay(toDelete.date, { month: "short", day: "numeric" }, locale),
                                time: toDelete.time,
                            })}
                        </p>
                        {isSomeoneElses(toDelete) && (
                            <p className="mt-3 rounded-lg bg-amber-500/10 px-3 py-2 text-sm text-amber-700 dark:text-amber-300">
                                {t("othersDialog.deleteNote", { staff: toDelete.staffName ?? "" })}
                            </p>
                        )}
                        <div className="mt-6 flex justify-end gap-3">
                            <button onClick={() => setToDelete(null)}
                                className="rounded-lg border border-border px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-background cursor-pointer">
                                {t("deleteDialog.keep")}
                            </button>
                            <button onClick={confirmDelete}
                                className="rounded-lg bg-red-500 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-red-600 cursor-pointer">
                                {t("deleteDialog.confirm")}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {exportOpen && (
                <ExportDialog
                    kind="appointments"
                    // starts with the period on screen; the professional filter goes along
                    initialRange={{ start, end }}
                    path="/api/v1/appointments/export/pdf"
                    extraParams={staff !== "ALL" ? { staff_id: staff } : undefined}
                    fallbackName={`appointments-${start}-${end}.pdf`}
                    onClose={() => setExportOpen(false)}
                />
            )}

            {pending && (
                <div className="fixed inset-0 z-60 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
                    <div role="alertdialog" aria-modal="true" className="w-full max-w-md rounded-2xl border border-border bg-surface p-6 shadow-2xl">
                        <h3 className="text-lg font-semibold text-foreground">
                            {t("othersDialog.title", { staff: pending.apt.staffName ?? "" })}
                        </h3>
                        <p className="mt-2 text-sm text-foreground-muted">
                            {t(pending.action === "status" ? "othersDialog.status" : "othersDialog.edit", {
                                staff: pending.apt.staffName ?? "",
                                client: pending.apt.clientName,
                                date: formatDay(pending.apt.date, { weekday: "short", day: "numeric", month: "short" }, locale),
                                time: pending.apt.time,
                                status: pending.action === "status" ? t(`status.${pending.status}`).toLowerCase() : "",
                            })}
                        </p>
                        <div className="mt-6 flex justify-end gap-3">
                            <button onClick={() => setPending(null)}
                                className="rounded-lg border border-border px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-background cursor-pointer">
                                {t("othersDialog.keep")}
                            </button>
                            <button onClick={confirmPending}
                                className="rounded-lg bg-primary px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-primary-hover cursor-pointer">
                                {t("othersDialog.confirm")}
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </main>
    )
}
