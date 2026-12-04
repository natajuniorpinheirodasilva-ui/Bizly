'use client'

import Link from "next/link"
import { useEffect, useMemo, useState } from "react"
import { useParams, useRouter, useSearchParams } from "next/navigation"
import { useLocale, useTranslations } from "next-intl"
import { toast } from "sonner"
import { ArrowLeft, CalendarPlus, Check, Copy, Download, ChevronLeft, ChevronRight, Clock, MapPin, MessageCircle, Phone, Plus, RefreshCw } from "lucide-react"
import LocaleSwitcher from "@/components/LocaleSwitcher"
import { apiFetch } from "@/lib/api"
import { useApiError } from "@/lib/apiError"
import { whatsappNumber } from "@/lib/whatsapp"

type Service = { id: string; name: string; description: string | null; duration: number; price: number }
type Staff = { id: string; name: string }
type Page = {
    company: { name: string; phone: string | null; address: string | null }
    currency: string
    timeZone: string
    today: string
    maxDaysAhead: number
    openDays: number[]
    accepting: boolean // false when the business used its monthly quota
    services: Service[]
    staff: Staff[]
    moved?: { slug: string; daysLeft: number } // an old address: go to the new one
}
type Confirmation = { company: string; service: string; staff: string; date: string; time: string; endTime: string; price: number; currency: string; manageToken: string }
// the appointment being moved (?reschedule=<the client's link token>)
type Moving = { token: string; date: string; time: string; client: string }
type Step = "service" | "staff" | "time" | "details"

const ANYONE = ""
const CONTACT_KEY = "bizly_booking_contact" // the client's own details, kept on their device only
const MOVED_KEY = "bizly_booking_moved" // set before leaving an old address, read by the new one

// YYYY-MM-DD plus n days, as plain calendar dates
const addDays = (iso: string, n: number) => {
    const [y, m, d] = iso.split("-").map(Number)
    return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10)
}
const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join("").toUpperCase()
const period = (time: string) => (time < "12:00" ? "morning" : time < "18:00" ? "afternoon" : "evening")


function readContact() {
    try {
        const saved = JSON.parse(localStorage.getItem(CONTACT_KEY) ?? "null")
        if (saved && typeof saved === "object") return { name: String(saved.name ?? ""), phone: String(saved.phone ?? ""), email: String(saved.email ?? "") }
    } catch { /* private mode or blocked storage: start empty */ }
    return null
}

const field = "w-full rounded-xl border border-border-strong bg-surface px-4 py-3 text-base text-foreground placeholder:text-foreground-subtle focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
const primaryButton = "inline-flex w-full items-center justify-center gap-2 rounded-xl bg-primary px-5 py-3.5 text-base font-semibold text-white transition-colors hover:bg-primary-hover disabled:opacity-50 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"

// Public page where clients book a time: one step per screen (service, professional, day and time, details),
// with what was picked always in view. Built for a phone opened from a WhatsApp link.
// Wall-clock time in an IANA zone -> UTC "YYYYMMDDTHHMMSSZ" (so .ics files need no VTIMEZONE block).
function utcStamp(date: string, time: string, timeZone: string) {
    const [y, mo, d] = date.split("-").map(Number)
    const [h, mi] = time.split(":").map(Number)
    const guess = Date.UTC(y, mo - 1, d, h, mi)
    const parts = Object.fromEntries(new Intl.DateTimeFormat("en-US", {
        timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
    }).formatToParts(new Date(guess)).map(p => [p.type, p.value]))
    const asLocal = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute)
    return icsTime(new Date(guess - (asLocal - guess)))
}

// 2026-12-03T16:00:00.000Z -> 20261203T160000Z
const icsTime = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "")

// Apple Calendar / Outlook: a one-event .ics file, downloaded on the client
function downloadIcs(ev: { title: string; start: string; end: string; location?: string; details: string }) {
    // RFC 5545 text: escape backslash, semicolon, comma and line breaks
    const esc = (v: string) => v.replace(/[\\;,]/g, m => "\\" + m).replace(/\r?\n/g, "\\n")
    const ics = [
        "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Bizly//Booking//PT", "CALSCALE:GREGORIAN", "METHOD:PUBLISH",
        "BEGIN:VEVENT",
        `UID:${ev.start}-${Math.random().toString(36).slice(2)}@bizly`,
        `DTSTAMP:${icsTime(new Date())}`,
        `DTSTART:${ev.start}`, `DTEND:${ev.end}`,
        `SUMMARY:${esc(ev.title)}`, `DESCRIPTION:${esc(ev.details)}`,
        ...(ev.location ? [`LOCATION:${esc(ev.location)}`] : []),
        "END:VEVENT", "END:VCALENDAR",
    ].join("\r\n")
    const url = URL.createObjectURL(new Blob([ics], { type: "text/calendar;charset=utf-8" }))
    const a = document.createElement("a")
    a.href = url
    a.download = "agendamento.ics"
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export default function BookingPage() {
    const { slug } = useParams<{ slug: string }>()
    const t = useTranslations("booking")
    const tCommon = useTranslations("common")
    const locale = useLocale()
    const apiError = useApiError()

    const router = useRouter()
    const search = useSearchParams()
    const rescheduleToken = search.get("reschedule")
    const [moving, setMoving] = useState<Moving | null>(null)
    const [page, setPage] = useState<Page | null>(null)
    const [movedDays, setMovedDays] = useState<number | null>(null) // came from an old address
    const [notFound, setNotFound] = useState(false)
    const [step, setStep] = useState<Step>("service")
    const [serviceId, setServiceId] = useState<string | null>(null)
    const [staffId, setStaffId] = useState<string | null>(null)
    const [days, setDays] = useState<{ key: string; list: string[] } | null>(null)
    const [date, setDate] = useState<string | null>(null)
    const [weekStart, setWeekStart] = useState<number | null>(null) // first day shown in the strip; null = follow the picked day
    const [slots, setSlots] = useState<{ key: string; times: string[] } | null>(null)
    const [time, setTime] = useState<string | null>(null)
    const [refresh, setRefresh] = useState(0) // bumped to reload days and times after a conflict
    const [form, setForm] = useState({ name: "", phone: "", email: "", notes: "", website: "" })
    const [showNotes, setShowNotes] = useState(false)
    const [remember, setRemember] = useState(true)
    const [isBooking, setIsBooking] = useState(false)
    const [done, setDone] = useState<Confirmation | null>(null)

    const base = `/api/v1/public/booking/${encodeURIComponent(slug)}`
    const singleStaff = page?.staff.length === 1
    const steps: Step[] = singleStaff ? ["service", "time", "details"] : ["service", "staff", "time", "details"]

    useEffect(() => {
        let ignore = false
        apiFetch(base)
            .then(async res => {
                if (ignore) return
                if (!res.ok) return setNotFound(true)
                const data: Page = await res.json()
                if (ignore) return
                if (data.moved) {
                    try { sessionStorage.setItem(MOVED_KEY, JSON.stringify({ to: data.moved.slug, daysLeft: data.moved.daysLeft })) } catch { /* no banner then */ }
                    return router.replace(`/book/${data.moved.slug}`)
                }
                try {
                    const moved = JSON.parse(sessionStorage.getItem(MOVED_KEY) ?? "null")
                    if (moved?.to === slug.toLowerCase()) setMovedDays(moved.daysLeft)
                } catch { /* ignore */ }
                setPage(data)
                // one professional: nothing to choose
                if (data.staff.length === 1) setStaffId(data.staff[0].id)
                // moving an appointment: same service and professional, straight to the times
                const wantService = search.get("service"), wantStaff = search.get("staff")
                if (rescheduleToken && wantService && data.services.some(sv => sv.id === wantService)) {
                    setServiceId(wantService)
                    if (wantStaff && data.staff.some(st => st.id === wantStaff)) setStaffId(wantStaff)
                    else if (data.staff.length > 1) setStaffId(ANYONE)
                    setStep("time")
                }
                const saved = readContact()
                if (saved) setForm(f => ({ ...f, ...saved }))
            })
            .catch(() => { if (!ignore) setNotFound(true) })
        return () => { ignore = true }
        // base follows slug; router is stable
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [base])

    // moving an appointment: what it was, to show while picking the new time
    useEffect(() => {
        if (!rescheduleToken) return
        let ignore = false
        apiFetch(`/api/v1/public/appointments/${encodeURIComponent(rescheduleToken)}`)
            .then(res => res.ok ? res.json() : null)
            .then(data => {
                if (ignore || !data) return
                if (data.changeable) setMoving({ token: rescheduleToken, date: data.date, time: data.time, client: data.client })
                else router.replace(`/a/${rescheduleToken}`) // cancelled or already past: the link page explains
            })
            .catch(() => undefined)
        return () => { ignore = true }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [rescheduleToken])

    // days with at least one free time, for this service and professional
    const daysKey = serviceId && staffId !== null ? `${serviceId}|${staffId}|${refresh}` : null
    useEffect(() => {
        if (!daysKey || !serviceId || staffId === null) return
        let ignore = false
        const params = new URLSearchParams({ service_id: serviceId })
        if (staffId) params.set("staff_id", staffId)
        apiFetch(`${base}/days?${params}`)
            .then(async res => {
                const data = await res.json().catch(() => null)
                if (ignore) return
                if (!res.ok) {
                    toast.error(apiError(data, t("slotsFailed")))
                    return setDays({ key: daysKey, list: [] })
                }
                setDays({ key: daysKey, list: data.days })
            })
            .catch(() => { if (!ignore) setDays({ key: daysKey, list: [] }) })
        return () => { ignore = true }
        // apiError/t only change with the language, which reloads the page
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [daysKey, base])
    const freeDays = days?.key === daysKey ? days.list : null

    // the picked day, or the first one with free times
    const day = date && freeDays?.includes(date) ? date : freeDays?.[0] ?? null

    const slotsKey = serviceId && staffId !== null && day ? `${serviceId}|${staffId}|${day}|${refresh}` : null
    useEffect(() => {
        if (!slotsKey || !serviceId || !day || staffId === null) return
        let ignore = false
        const params = new URLSearchParams({ service_id: serviceId, date: day })
        if (staffId) params.set("staff_id", staffId)
        apiFetch(`${base}/slots?${params}`)
            .then(async res => {
                const data = await res.json().catch(() => null)
                if (ignore) return
                if (!res.ok) {
                    toast.error(apiError(data, t("slotsFailed")))
                    return setSlots({ key: slotsKey, times: [] })
                }
                setSlots({ key: slotsKey, times: data.slots })
            })
            .catch(() => { if (!ignore) setSlots({ key: slotsKey, times: [] }) })
        return () => { ignore = true }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [slotsKey, base])
    const times = slots?.key === slotsKey ? slots.times : null

    const money = useMemo(() => {
        const f = new Intl.NumberFormat(locale, { style: "currency", currency: page?.currency || "BRL" }) // empty when the link is off
        return (v: number) => f.format(v)
    }, [locale, page?.currency])
    const formatDay = (iso: string, opts: Intl.DateTimeFormatOptions) => new Date(iso + "T12:00:00Z").toLocaleDateString(locale, { ...opts, timeZone: "UTC" })

    const service = page?.services.find(s => s.id === serviceId)
    const staffName = staffId ? page?.staff.find(s => s.id === staffId)?.name : t("anyone")

    function go(next: Step) {
        setStep(next)
        window.scrollTo({ top: 0, behavior: "smooth" })
    }
    function back() {
        const i = steps.indexOf(step)
        if (i > 0) go(steps[i - 1])
    }
    function pickService(id: string) {
        setServiceId(id)
        setTime(null)
        setWeekStart(null)
        go(singleStaff ? "time" : "staff")
    }
    function pickStaff(id: string) {
        setStaffId(id)
        setTime(null)
        setWeekStart(null)
        go("time")
    }
    function pickTime(tm: string) {
        setDate(day)
        setTime(tm)
        go("details")
    }

    async function handleBook(e: React.FormEvent) {
        e.preventDefault()
        if (!serviceId || staffId === null || !date || !time) return
        if (!moving && !form.name.trim()) return toast.error(t("nameRequired"))
        if (!moving && !form.phone.trim() && !form.email.trim()) return toast.error(t("contactRequired"))
        setIsBooking(true)
        try {
            const res = await apiFetch(`${base}/appointments`, {
                method: "POST",
                // moving: the client stays the same, the API takes them from the old appointment
                body: JSON.stringify(moving
                    ? { serviceId, staffId, date, time, notes: form.notes, website: form.website, reschedule: moving.token }
                    : { serviceId, staffId, date, time, ...form }),
            })
            const data = await res.json().catch(() => null)
            if (!res.ok) {
                toast.error(apiError(data, t("bookFailed")))
                // the time was just taken: back to the times, freshly loaded
                if (res.status === 409) {
                    setTime(null)
                    setRefresh(n => n + 1)
                    go("time")
                }
                return
            }
            if (moving) {
                setDone(data)
                window.scrollTo({ top: 0 })
                return
            }
            try {
                if (remember) localStorage.setItem(CONTACT_KEY, JSON.stringify({ name: form.name, phone: form.phone, email: form.email }))
                else localStorage.removeItem(CONTACT_KEY)
            } catch { /* storage blocked: nothing to remember */ }
            setDone(data)
            window.scrollTo({ top: 0 })
        } catch {
            toast.error(tCommon("unexpectedError"))
        } finally {
            setIsBooking(false)
        }
    }

    function bookAgain() {
        if (moving) {
            setMoving(null)
            router.replace(`/book/${slug}`)
        }
        setDone(null)
        setServiceId(null)
        setTime(null)
        setDate(null)
        setForm(f => ({ ...f, notes: "" }))
        setRefresh(n => n + 1)
        go("service")
    }

    // ---------- frame ----------

    const company = page?.company
    const shell = (children: React.ReactNode, aside?: React.ReactNode) => (
        <div className="flex min-h-screen flex-col bg-background text-foreground">
            <header className="border-b border-border bg-surface">
                <div className="mx-auto flex max-w-5xl items-center gap-3 px-4 py-4 sm:px-6">
                    {company ? (
                        <span aria-hidden="true" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-ink font-display text-base font-bold text-background">
                            {initials(company.name)}
                        </span>
                    ) : <span className="h-11 w-11 shrink-0 animate-pulse rounded-full bg-surface-muted" />}
                    <div className="min-w-0 flex-1">
                        <p className="truncate font-display text-lg font-bold leading-tight text-ink">{company?.name ?? ""}</p>
                        {company && (company.address || company.phone) && (
                            <div className="mt-0.5 flex flex-wrap gap-x-3 text-xs text-foreground-muted">
                                {company.address && (
                                    <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(company.address)}`} target="_blank" rel="noreferrer"
                                        className="flex min-w-0 items-center gap-1 hover:text-foreground">
                                        <MapPin className="h-3.5 w-3.5 shrink-0" /><span className="truncate">{company.address}</span>
                                    </a>
                                )}
                                {company.phone && (
                                    <a href={`tel:${company.phone.replace(/[^\d+]/g, "")}`} className="flex items-center gap-1 hover:text-foreground">
                                        <Phone className="h-3.5 w-3.5" />{company.phone}
                                    </a>
                                )}
                            </div>
                        )}
                    </div>
                    <LocaleSwitcher />
                </div>
            </header>
            <main className="mx-auto w-full max-w-5xl flex-1 px-4 pb-12 pt-6 sm:px-6 lg:grid lg:grid-cols-[minmax(0,1fr)_320px] lg:gap-10 lg:pb-12">
                <div className="min-w-0">
                    {moving && !done && (
                        <p role="status" className="mb-5 flex items-start gap-2 rounded-xl border border-primary/30 bg-primary/5 px-4 py-3 text-sm text-foreground">
                            <RefreshCw className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                            {t("moving.banner", { day: formatDay(moving.date, { weekday: "long", day: "numeric", month: "long" }), time: moving.time })}
                        </p>
                    )}
                    {movedDays !== null && (
                        <p role="status" className="mb-5 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-foreground">
                            {t("movedLink", { days: movedDays })}
                        </p>
                    )}
                    {children}
                </div>
                {aside && <aside className="hidden lg:block">{aside}</aside>}
            </main>
            <footer className="pb-8 text-center text-xs text-foreground-subtle">
                {t.rich("poweredBy", { brand: chunks => <Link href="/" className="font-medium text-primary">{chunks}</Link> })}
            </footer>
        </div>
    )

    if (notFound) {
        return shell(
            <div className="mx-auto max-w-md py-10 text-center">
                <h1 className="font-display text-2xl font-bold text-ink">{t("notFoundTitle")}</h1>
                <p className="mt-2 text-foreground-muted">{t("notFoundBody")}</p>
            </div>,
        )
    }
    if (!page) {
        return shell(<div className="space-y-3">{Array.from({ length: 4 }).map((_, i) => <div key={i} className="h-20 animate-pulse rounded-2xl bg-surface-muted" />)}</div>)
    }

    // ---------- done ----------

    if (done) {
        const manageUrl = typeof window !== "undefined" ? `${window.location.origin}/a/${done.manageToken}` : `/a/${done.manageToken}`
        const [h, m] = done.time.split(":").map(Number)
        const [eh, em] = done.endTime.split(":").map(Number)
        const stamp = (hh: number, mm: number) => `${done.date.replaceAll("-", "")}T${String(hh).padStart(2, "0")}${String(mm).padStart(2, "0")}00`
        const calendar = `https://calendar.google.com/calendar/render?${new URLSearchParams({
            action: "TEMPLATE",
            text: `${done.service} · ${done.company}`,
            dates: `${stamp(h, m)}/${stamp(eh, em)}`,
            ctz: page.timeZone,
            details: `${t("done.calendarDetails", { staff: done.staff })}\n${t("done.calendarManage")} ${manageUrl}`,
            ...(page.company.address ? { location: page.company.address } : {}),
        })}`
        const whatsapp = page.company.phone && `https://wa.me/${whatsappNumber(page.company.phone, page.currency)}?text=${encodeURIComponent(
            t("done.whatsappMessage", { service: done.service, day: formatDay(done.date, { weekday: "long", day: "numeric", month: "long" }), time: done.time }))}`

        return shell(
            <div className="mx-auto max-w-md">
                <div className="flex items-center gap-3">
                    <span className="flex h-10 w-10 items-center justify-center rounded-full bg-primary text-white"><Check className="h-5 w-5" strokeWidth={3} /></span>
                    <h1 className="font-display text-3xl font-bold tracking-tight text-ink">{moving ? t("done.movedTitle") : t("done.title")}</h1>
                </div>
                <p className="mt-2 text-foreground-muted">{moving
                    ? t("done.movedBody", { day: formatDay(moving.date, { weekday: "long", day: "numeric", month: "long" }), time: moving.time })
                    : t("done.body", { company: done.company })}</p>

                {/* the appointment, like the card on the business's schedule */}
                <div className="mt-6 overflow-hidden rounded-2xl border border-border bg-surface">
                    <div className="border-b border-dashed border-border-strong px-5 py-5">
                        <p className="text-sm font-medium text-foreground-muted first-letter:uppercase">{formatDay(done.date, { weekday: "long", day: "numeric", month: "long" })}</p>
                        <p className="mt-1 flex items-baseline gap-2">
                            <span className="rounded-lg bg-highlight px-2 py-0.5 font-display text-4xl font-bold tabular-nums text-highlight-foreground">{done.time}</span>
                            <span className="text-sm text-foreground-muted">{t("done.until", { time: done.endTime })}</span>
                        </p>
                    </div>
                    <dl className="space-y-2 px-5 py-4 text-sm">
                        <div className="flex justify-between gap-4"><dt className="text-foreground-muted">{t("summary.service")}</dt><dd className="text-right font-medium">{done.service}</dd></div>
                        <div className="flex justify-between gap-4"><dt className="text-foreground-muted">{t("summary.staff")}</dt><dd className="text-right font-medium">{done.staff}</dd></div>
                        <div className="flex justify-between gap-4"><dt className="text-foreground-muted">{t("summary.price")}</dt><dd className="text-right font-medium">{money(done.price)}</dd></div>
                        {page.company.address && <div className="flex justify-between gap-4"><dt className="text-foreground-muted">{t("summary.where")}</dt><dd className="text-right font-medium">{page.company.address}</dd></div>}
                    </dl>
                </div>

                {/* the client's own link: cancel or move it later */}
                <div className="mt-4 rounded-2xl border border-border bg-surface px-5 py-4">
                    <p className="text-sm font-medium">{t("done.manageTitle")}</p>
                    <p className="mt-0.5 text-sm text-foreground-muted">{t("done.manageText")}</p>
                    <div className="mt-3 flex items-center gap-2">
                        <a href={manageUrl} className="min-w-0 flex-1 truncate rounded-lg bg-background px-3 py-2 text-sm text-primary underline-offset-2 hover:underline">{manageUrl.replace(/^https?:\/\//, "")}</a>
                        <button type="button" aria-label={t("done.copy")} title={t("done.copy")}
                            onClick={() => navigator.clipboard?.writeText(manageUrl).then(() => toast.success(t("done.copied")), () => undefined)}
                            className="shrink-0 rounded-lg border border-border p-2 text-foreground-muted hover:bg-background hover:text-foreground cursor-pointer">
                            <Copy className="h-4 w-4" />
                        </button>
                    </div>
                </div>

                <div className="mt-6 space-y-2">
                    <a href={calendar} target="_blank" rel="noreferrer" className={primaryButton}><CalendarPlus className="h-5 w-5" />{t("done.addGoogle")}</a>
                    <button type="button"
                        onClick={() => downloadIcs({
                            title: `${done.service} · ${done.company}`,
                            start: utcStamp(done.date, done.time, page.timeZone),
                            end: utcStamp(done.date, done.endTime, page.timeZone),
                            location: page.company.address ?? undefined,
                            details: `${t("done.calendarDetails", { staff: done.staff })}\n${t("done.calendarManage")} ${manageUrl}`,
                        })}
                        className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-border-strong bg-surface px-5 py-3.5 text-base font-semibold text-foreground transition-colors hover:bg-surface-muted cursor-pointer">
                        <Download className="h-5 w-5" />{t("done.addIcs")}
                    </button>
                    {whatsapp && (
                        <a href={whatsapp} target="_blank" rel="noreferrer"
                            className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-border-strong bg-surface px-5 py-3.5 text-base font-semibold text-foreground transition-colors hover:bg-surface-muted">
                            <MessageCircle className="h-5 w-5" />{t("done.whatsapp")}
                        </a>
                    )}
                    <button type="button" onClick={bookAgain} className="w-full py-3 text-sm font-semibold text-primary hover:underline cursor-pointer">{t("done.again")}</button>
                </div>
            </div>,
        )
    }

    if (!page.accepting || page.services.length === 0 || page.staff.length === 0 || page.openDays.length === 0) {
        return shell(
            <div className="mx-auto max-w-md py-10 text-center">
                <h1 className="font-display text-2xl font-bold text-ink">{t("unavailableTitle")}</h1>
                <p className="mt-2 text-foreground-muted">{t("unavailable")}</p>
            </div>,
        )
    }

    // ---------- steps ----------

    // the details step needs a picked time (it may have been taken meanwhile): otherwise show the times
    if (step === "details" && !(service && date && time)) return shell(null)
    const stepIndex = steps.indexOf(step)
    const heading = (title: string) => (
        <div className="mb-5">
            <div className="flex items-center gap-3">
                {stepIndex > 0 && (
                    <button type="button" onClick={back} aria-label={t("back")}
                        className="-ml-2 flex h-9 w-9 items-center justify-center rounded-full text-foreground hover:bg-surface-muted cursor-pointer">
                        <ArrowLeft className="h-5 w-5" />
                    </button>
                )}
                <p className="text-sm text-foreground-muted">{t("progress", { step: stepIndex + 1, total: steps.length })}</p>
            </div>
            <div className="mt-2 flex gap-1.5" aria-hidden="true">
                {steps.map((s, i) => <span key={s} className={`h-1 flex-1 rounded-full ${i <= stepIndex ? "bg-primary" : "bg-border"}`} />)}
            </div>
            <h1 className="mt-5 font-display text-2xl font-bold tracking-tight text-ink sm:text-3xl">{title}</h1>
        </div>
    )

    // what was picked so far; each row goes back to its step
    const picked = [
        service && { step: "service" as Step, label: t("summary.service"), value: service.name, extra: `${t("minutes", { minutes: service.duration })} · ${money(service.price)}` },
        service && !singleStaff && staffId !== null && { step: "staff" as Step, label: t("summary.staff"), value: staffName ?? "" },
        time && date && step === "details" && { step: "time" as Step, label: t("summary.when"), value: `${formatDay(date, { weekday: "short", day: "numeric", month: "short" })}, ${time}` },
    ].filter(Boolean) as { step: Step; label: string; value: string; extra?: string }[]

    const summaryCard = picked.length > 0 && (
        <div className="sticky top-6 rounded-2xl border border-border bg-surface p-5">
            <p className="font-display text-base font-bold text-ink">{t("summary.title")}</p>
            <dl className="mt-3 space-y-3 text-sm">
                {picked.map(p => (
                    <div key={p.step} className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                            <dt className="text-xs text-foreground-muted">{p.label}</dt>
                            <dd className="font-medium first-letter:uppercase">{p.value}</dd>
                            {p.extra && <dd className="text-xs text-foreground-muted">{p.extra}</dd>}
                        </div>
                        {p.step !== step && (
                            <button type="button" onClick={() => go(p.step)} className="shrink-0 text-xs font-semibold text-primary hover:underline cursor-pointer">{t("summary.change")}</button>
                        )}
                    </div>
                ))}
            </dl>
        </div>
    )

    // phone: the summary card is hidden, so the choice so far sits under the title, with a way back to it
    const mobilePicked = service && (step === "staff" || step === "time") && (
        <div className="-mt-2 mb-5 flex items-center justify-between gap-3 rounded-xl bg-surface-muted px-4 py-2.5 text-sm lg:hidden">
            <p className="min-w-0 truncate">
                <span className="font-medium">{service.name}</span>
                <span className="text-foreground-muted"> · {t("minutes", { minutes: service.duration })} · {money(service.price)}{step === "time" && !singleStaff && staffName ? ` · ${staffName}` : ""}</span>
            </p>
            <button type="button" onClick={() => go("service")} className="shrink-0 font-semibold text-primary hover:underline cursor-pointer">{t("summary.change")}</button>
        </div>
    )

    let content: React.ReactNode
    if (step === "service") {
        content = (
            <>
                {heading(t("steps.service"))}
                <ul className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-surface">
                    {page.services.map(s => (
                        <li key={s.id}>
                            <button type="button" onClick={() => pickService(s.id)}
                                className={`flex w-full items-center gap-4 px-5 py-4 text-left transition-colors hover:bg-surface-muted cursor-pointer ${s.id === serviceId ? "bg-primary-light" : ""}`}>
                                <span className="min-w-0 flex-1">
                                    <span className="block font-semibold text-foreground">{s.name}</span>
                                    {s.description && <span className="mt-0.5 block text-sm text-foreground-muted">{s.description}</span>}
                                    <span className="mt-1 flex items-center gap-1 text-sm text-foreground-muted"><Clock className="h-3.5 w-3.5" />{t("minutes", { minutes: s.duration })}</span>
                                </span>
                                <span className="shrink-0 text-right">
                                    <span className="block font-semibold tabular-nums text-foreground">{money(s.price)}</span>
                                    <span className="mt-1 inline-flex items-center text-sm font-semibold text-primary">{t("choose")}<ChevronRight className="h-4 w-4" /></span>
                                </span>
                            </button>
                        </li>
                    ))}
                </ul>
            </>
        )
    } else if (step === "staff") {
        const people = [{ id: ANYONE, name: t("anyone"), hint: t("anyoneHint") }, ...page.staff.map(s => ({ ...s, hint: "" }))]
        content = (
            <>
                {heading(t("steps.staff"))}
                {mobilePicked}
                <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                    {people.map(p => (
                        <li key={p.id || "anyone"}>
                            <button type="button" onClick={() => pickStaff(p.id)}
                                className={`flex h-full w-full flex-col items-center rounded-2xl border bg-surface px-3 py-5 text-center transition-colors hover:border-primary cursor-pointer ${staffId === p.id ? "border-primary ring-2 ring-primary/20" : "border-border"}`}>
                                <span aria-hidden="true" className={`flex h-14 w-14 items-center justify-center rounded-full font-display text-lg font-bold ${p.id ? "bg-primary-light text-primary-dark" : "border-2 border-dashed border-border-strong text-foreground-muted"}`}>
                                    {p.id ? initials(p.name) : "?"}
                                </span>
                                <span className="mt-3 font-semibold text-foreground">{p.name}</span>
                                {p.hint && <span className="mt-0.5 text-xs text-foreground-muted">{p.hint}</span>}
                            </button>
                        </li>
                    ))}
                </ul>
            </>
        )
    } else if (step === "time") {
        // the strip shows a week at a time, from today to the end of the booking window
        const windowDays = Array.from({ length: page.maxDaysAhead + 1 }, (_, i) => addDays(page.today, i))
        const dayIndex = day ? windowDays.indexOf(day) : 0
        const start = Math.min(Math.max(weekStart ?? dayIndex, 0), Math.max(windowDays.length - 7, 0))
        const shown = windowDays.slice(start, start + 7)
        const groups = (["morning", "afternoon", "evening"] as const)
            .map(p => ({ p, list: (times ?? []).filter(tm => period(tm) === p) }))
            .filter(g => g.list.length > 0)

        content = (
            <>
                {heading(t("steps.time"))}
                {mobilePicked}
                {freeDays === null ? (
                    <div className="space-y-3"><div className="h-20 animate-pulse rounded-2xl bg-surface-muted" /><div className="h-40 animate-pulse rounded-2xl bg-surface-muted" /></div>
                ) : freeDays.length === 0 ? (
                    <div className="rounded-2xl border border-border bg-surface p-6 text-center">
                        <p className="font-semibold">{t("noDays", { days: page.maxDaysAhead })}</p>
                        <p className="mt-1 text-sm text-foreground-muted">{page.company.phone ? t("noDaysContact", { phone: page.company.phone }) : t("noDaysOther")}</p>
                    </div>
                ) : (
                    <>
                        <div className="flex items-center justify-between">
                            <p className="font-semibold first-letter:uppercase">{formatDay(shown[0], { month: "long", year: "numeric" })}</p>
                            <div className="flex gap-1">
                                <button type="button" onClick={() => setWeekStart(Math.max(0, start - 7))} disabled={start === 0} aria-label={t("prevWeek")}
                                    className="flex h-9 w-9 items-center justify-center rounded-full border border-border bg-surface hover:bg-surface-muted disabled:opacity-40 cursor-pointer disabled:cursor-default">
                                    <ChevronLeft className="h-4 w-4" />
                                </button>
                                <button type="button" onClick={() => setWeekStart(start + 7)} disabled={start + 7 >= windowDays.length} aria-label={t("nextWeek")}
                                    className="flex h-9 w-9 items-center justify-center rounded-full border border-border bg-surface hover:bg-surface-muted disabled:opacity-40 cursor-pointer disabled:cursor-default">
                                    <ChevronRight className="h-4 w-4" />
                                </button>
                            </div>
                        </div>
                        <div className="mt-3 grid grid-cols-7 gap-1.5">
                            {shown.map(d => {
                                const free = freeDays.includes(d)
                                const active = d === day
                                return (
                                    <button key={d} type="button" disabled={!free} onClick={() => { setDate(d); setTime(null) }}
                                        aria-pressed={active} aria-label={formatDay(d, { weekday: "long", day: "numeric", month: "long" })}
                                        className={`flex flex-col items-center rounded-xl py-2.5 transition-colors ${active
                                            ? "bg-ink text-background"
                                            : free ? "bg-surface text-foreground hover:bg-surface-muted cursor-pointer border border-border" : "text-foreground-subtle line-through decoration-1"}`}>
                                        <span className="text-[11px] font-medium capitalize">{d === page.today ? t("today") : formatDay(d, { weekday: "short" }).replace(".", "")}</span>
                                        <span className="mt-0.5 text-lg font-bold tabular-nums">{formatDay(d, { day: "numeric" })}</span>
                                    </button>
                                )
                            })}
                        </div>

                        <div className="mt-6">
                            {day && <p className="mb-3 text-sm font-medium text-foreground-muted first-letter:uppercase">{formatDay(day, { weekday: "long", day: "numeric", month: "long" })}</p>}
                            {times === null ? (
                                <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">{Array.from({ length: 8 }).map((_, i) => <div key={i} className="h-12 animate-pulse rounded-xl bg-surface-muted" />)}</div>
                            ) : times.length === 0 ? (
                                <p className="text-sm text-foreground-muted">{t("noTimes")}</p>
                            ) : (
                                <div className="space-y-5">
                                    {groups.map(g => (
                                        <div key={g.p}>
                                            <p className="mb-2 text-sm font-semibold text-foreground">{t(`periods.${g.p}`)}</p>
                                            <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                                                {g.list.map(tm => (
                                                    <button key={tm} type="button" onClick={() => pickTime(tm)}
                                                        className={`rounded-xl border py-3 text-base font-semibold tabular-nums transition-colors cursor-pointer ${tm === time && day === date
                                                            ? "border-highlight bg-highlight text-highlight-foreground"
                                                            : "border-border bg-surface text-foreground hover:border-primary hover:text-primary"}`}>
                                                        {tm}
                                                    </button>
                                                ))}
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>
                    </>
                )}
            </>
        )
    } else if (service && date && time) { // details
        content = (
            <>
                {heading(t("steps.details"))}
                {/* on a phone the summary card is hidden: show the picked time here */}
                <div className="mb-5 flex items-center justify-between gap-3 rounded-2xl border border-border bg-surface px-4 py-3 lg:hidden">
                    <div className="min-w-0">
                        <p className="text-sm font-medium first-letter:uppercase">{formatDay(date, { weekday: "long", day: "numeric", month: "long" })}</p>
                        <p className="text-sm text-foreground-muted"><span className="rounded bg-highlight px-1 font-semibold text-highlight-foreground">{time}</span> · {service.name} · {staffName}</p>
                    </div>
                    <button type="button" onClick={() => go("time")} className="shrink-0 text-sm font-semibold text-primary hover:underline cursor-pointer">{t("summary.change")}</button>
                </div>
                <form onSubmit={handleBook} className="space-y-4">
                    {moving ? (
                        <p className="flex items-start gap-2 rounded-xl border border-primary/30 bg-primary/5 px-4 py-3 text-sm">
                            <RefreshCw className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                            <span>{t("moving.confirm", { name: moving.client, day: formatDay(moving.date, { weekday: "short", day: "numeric", month: "short" }), time: moving.time })}</span>
                        </p>
                    ) : <>
                    <label className="block">
                        <span className="mb-1.5 block text-sm font-medium">{t("fields.name")}</span>
                        <input className={field} autoComplete="name" required maxLength={120}
                            value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} />
                    </label>
                    <label className="block">
                        <span className="mb-1.5 block text-sm font-medium">{t("fields.phone")}</span>
                        <input className={field} type="tel" inputMode="tel" autoComplete="tel" maxLength={30} placeholder={t("fields.phonePlaceholder")}
                            value={form.phone} onChange={e => setForm({ ...form, phone: e.target.value })} />
                    </label>
                    <label className="block">
                        <span className="mb-1.5 block text-sm font-medium">{t("fields.email")} <span className="font-normal text-foreground-muted">{t("fields.optional")}</span></span>
                        <input className={field} type="email" autoComplete="email"
                            value={form.email} onChange={e => setForm({ ...form, email: e.target.value })} />
                    </label>
                    <p className="text-xs text-foreground-muted">{t("contactHint")}</p>
                    </>}
                    {showNotes ? (
                        <label className="block">
                            <span className="mb-1.5 block text-sm font-medium">{t("fields.notes")} <span className="font-normal text-foreground-muted">{t("fields.optional")}</span></span>
                            <textarea className={field} rows={3} maxLength={500} autoFocus
                                value={form.notes} onChange={e => setForm({ ...form, notes: e.target.value })} />
                        </label>
                    ) : (
                        <button type="button" onClick={() => setShowNotes(true)} className="inline-flex items-center gap-1 text-sm font-semibold text-primary hover:underline cursor-pointer">
                            <Plus className="h-4 w-4" />{t("addNote")}
                        </button>
                    )}
                    {/* honeypot: hidden from people, bots fill it */}
                    <input tabIndex={-1} autoComplete="off" aria-hidden="true" className="hidden" name="website"
                        value={form.website} onChange={e => setForm({ ...form, website: e.target.value })} />
                    {!moving && (
                        <label className="flex cursor-pointer items-center gap-2 text-sm text-foreground-muted">
                            <input type="checkbox" className="h-4 w-4 accent-primary" checked={remember} onChange={e => setRemember(e.target.checked)} />
                            {t("remember")}
                        </label>
                    )}
                    <button type="submit" disabled={isBooking} className={primaryButton}>
                        {isBooking ? t("booking") : moving ? t("moving.submit") : t("confirmWithPrice", { price: money(service.price) })}
                    </button>
                </form>
            </>
        )
    }

    return shell(content, summaryCard)
}
