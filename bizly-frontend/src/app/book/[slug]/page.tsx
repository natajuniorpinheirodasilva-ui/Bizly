'use client'

import Link from "next/link"
import { useEffect, useMemo, useState } from "react"
import { useParams } from "next/navigation"
import { useLocale, useTranslations } from "next-intl"
import { toast } from "sonner"
import { CalendarCheck, Check, Clock, MapPin, Phone, User } from "lucide-react"
import LocaleSwitcher from "@/components/LocaleSwitcher"
import { apiFetch } from "@/lib/api"
import { useApiError } from "@/lib/apiError"

type Service = { id: string; name: string; description: string | null; duration: number; price: number }
type Staff = { id: string; name: string }
type Page = {
    company: { name: string; phone: string | null; address: string | null }
    currency: string
    today: string
    maxDaysAhead: number
    openDays: number[]
    accepting: boolean // false when the business used its monthly quota
    services: Service[]
    staff: Staff[]
}
type Confirmation = { company: string; service: string; staff: string; date: string; time: string; endTime: string; price: number; currency: string }

const ANYONE = ""

// YYYY-MM-DD plus n days, as plain calendar dates
const addDays = (iso: string, n: number) => {
    const [y, m, d] = iso.split("-").map(Number)
    const date = new Date(Date.UTC(y, m - 1, d + n))
    return date.toISOString().slice(0, 10)
}
const weekday = (iso: string) => new Date(iso + "T12:00:00Z").getUTCDay()

const card = "rounded-2xl border border-border bg-surface p-5 shadow-sm"
const choice = (active: boolean) =>
    `w-full rounded-xl border px-4 py-3 text-left transition-colors cursor-pointer ${active
        ? "border-primary bg-primary/10 ring-1 ring-primary"
        : "border-border bg-background hover:border-primary/50"}`
const input = "w-full rounded-lg border border-border bg-background px-4 py-2.5 text-sm text-foreground placeholder:text-foreground-muted focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"

// Public page where clients book a time. Works for any business that takes appointments.
export default function BookingPage() {
    const { slug } = useParams<{ slug: string }>()
    const t = useTranslations("booking")
    const tCommon = useTranslations("common")
    const locale = useLocale()
    const apiError = useApiError()

    const [page, setPage] = useState<Page | null>(null)
    const [notFound, setNotFound] = useState(false)
    const [serviceId, setServiceId] = useState<string | null>(null)
    const [staffId, setStaffId] = useState<string | null>(null)
    const [date, setDate] = useState<string | null>(null)
    const [slots, setSlots] = useState<{ key: string; times: string[] } | null>(null)
    const [time, setTime] = useState<string | null>(null)
    const [refresh, setRefresh] = useState(0) // bumped to reload the times
    const [form, setForm] = useState({ name: "", phone: "", email: "", notes: "", website: "" })
    const [isBooking, setIsBooking] = useState(false)
    const [done, setDone] = useState<Confirmation | null>(null)

    const base = `/api/v1/public/booking/${encodeURIComponent(slug)}`

    useEffect(() => {
        let ignore = false
        apiFetch(base)
            .then(async res => {
                if (ignore) return
                if (!res.ok) return setNotFound(true)
                const data: Page = await res.json()
                if (ignore) return
                setPage(data)
                // one professional: nothing to choose
                if (data.staff.length === 1) setStaffId(data.staff[0].id)
            })
            .catch(() => { if (!ignore) setNotFound(true) })
        return () => { ignore = true }
    }, [base])

    const slotsKey = serviceId && staffId !== null && date ? `${serviceId}|${staffId}|${date}` : null
    useEffect(() => {
        if (!slotsKey || !serviceId || !date || staffId === null) return
        let ignore = false
        const params = new URLSearchParams({ service_id: serviceId, date })
        if (staffId) params.set("staff_id", staffId)
        apiFetch(`${base}/slots?${params}`)
            .then(async res => {
                const data = await res.json().catch(() => null)
                if (ignore) return
                if (!res.ok) {
                    toast.error(apiError(data, t("slotsFailed")))
                    setSlots({ key: slotsKey, times: [] })
                    return
                }
                setSlots({ key: slotsKey, times: data.slots })
            })
            .catch(() => { if (!ignore) setSlots({ key: slotsKey, times: [] }) })
        return () => { ignore = true }
        // apiError/t only change with the language, which reloads the page
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [slotsKey, base, refresh])

    const money = useMemo(() => {
        const f = new Intl.NumberFormat(locale, { style: "currency", currency: page?.currency ?? "BRL" })
        return (v: number) => f.format(v)
    }, [locale, page?.currency])

    const days = useMemo(() => {
        if (!page) return []
        const open = new Set(page.openDays)
        return Array.from({ length: page.maxDaysAhead + 1 }, (_, i) => addDays(page.today, i)).filter(d => open.has(weekday(d)))
    }, [page])

    const service = page?.services.find(s => s.id === serviceId)
    const staffName = staffId ? page?.staff.find(s => s.id === staffId)?.name : t("anyone")
    const times = slots?.key === slotsKey ? slots.times : null
    const formatDay = (iso: string, opts: Intl.DateTimeFormatOptions) => new Date(iso + "T12:00:00Z").toLocaleDateString(locale, { ...opts, timeZone: "UTC" })

    function pickService(id: string) {
        setServiceId(id)
        setTime(null)
    }
    function pickStaff(id: string) {
        setStaffId(id)
        setTime(null)
    }
    function pickDate(d: string) {
        setDate(d)
        setTime(null)
    }

    async function handleBook(e: React.FormEvent) {
        e.preventDefault()
        if (!serviceId || staffId === null || !date || !time) return
        if (!form.name.trim()) return toast.error(t("nameRequired"))
        if (!form.phone.trim() && !form.email.trim()) return toast.error(t("contactRequired"))
        setIsBooking(true)
        try {
            const res = await apiFetch(`${base}/appointments`, {
                method: "POST",
                body: JSON.stringify({ serviceId, staffId, date, time, ...form }),
            })
            const data = await res.json().catch(() => null)
            if (!res.ok) {
                toast.error(apiError(data, t("bookFailed")))
                // the time may have just been taken: refresh the list
                if (res.status === 409) {
                    setTime(null)
                    setSlots(null)
                    setRefresh(n => n + 1)
                }
                return
            }
            setDone(data)
        } catch {
            toast.error(tCommon("unexpectedError"))
        } finally {
            setIsBooking(false)
        }
    }

    const shell = (children: React.ReactNode) => (
        <div className="flex min-h-screen flex-col bg-background text-foreground">
            <nav className="flex w-full items-center justify-between border-b border-border bg-navbar px-4 py-3 text-navbar-foreground sm:px-8">
                <span className="truncate text-lg font-semibold tracking-tight">{page?.company.name ?? ""}</span>
                <LocaleSwitcher />
            </nav>
            <main className="mx-auto w-full max-w-2xl flex-1 space-y-4 p-4 sm:p-6">{children}</main>
            <footer className="py-6 text-center text-xs text-foreground-muted">
                {t.rich("poweredBy", { brand: chunks => <Link href="/" className="font-medium text-primary">{chunks}</Link> })}
            </footer>
        </div>
    )

    if (notFound) {
        return shell(
            <div className={`${card} text-center`}>
                <h1 className="text-lg font-semibold">{t("notFoundTitle")}</h1>
                <p className="mt-2 text-sm text-foreground-muted">{t("notFoundBody")}</p>
            </div>,
        )
    }
    if (!page) {
        return shell(<div className="space-y-3">{Array.from({ length: 3 }).map((_, i) => <div key={i} className="h-24 animate-pulse rounded-2xl bg-border" />)}</div>)
    }

    if (done) {
        return shell(
            <div className={`${card} space-y-4 text-center`}>
                <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-primary/10">
                    <CalendarCheck className="h-7 w-7 text-primary" />
                </div>
                <h1 className="text-xl font-semibold">{t("doneTitle")}</h1>
                <p className="text-sm text-foreground-muted">{t("doneBody", { company: done.company })}</p>
                <dl className="mx-auto max-w-sm space-y-2 rounded-xl bg-background p-4 text-left text-sm">
                    <div className="flex justify-between gap-4"><dt className="text-foreground-muted">{t("summary.service")}</dt><dd className="font-medium">{done.service}</dd></div>
                    <div className="flex justify-between gap-4"><dt className="text-foreground-muted">{t("summary.staff")}</dt><dd className="font-medium">{done.staff}</dd></div>
                    <div className="flex justify-between gap-4"><dt className="text-foreground-muted">{t("summary.when")}</dt>
                        <dd className="font-medium first-letter:uppercase">{formatDay(done.date, { weekday: "long", day: "numeric", month: "long" })}, {done.time}–{done.endTime}</dd></div>
                    <div className="flex justify-between gap-4"><dt className="text-foreground-muted">{t("summary.price")}</dt><dd className="font-medium">{money(done.price)}</dd></div>
                </dl>
                {page.company.phone && <p className="text-xs text-foreground-muted">{t("doneContact", { phone: page.company.phone })}</p>}
            </div>,
        )
    }

    const step = (n: number, title: string, children: React.ReactNode) => (
        <section className={card}>
            <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold">
                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-primary text-xs text-white">{n}</span>
                {title}
            </h2>
            {children}
        </section>
    )

    return shell(
        <>
            <header className="space-y-1 px-1">
                <h1 className="text-2xl font-bold tracking-tight">{t("title")}</h1>
                <p className="text-sm text-foreground-muted">{t("subtitle", { company: page.company.name })}</p>
                <div className="flex flex-wrap gap-x-4 gap-y-1 pt-1 text-xs text-foreground-muted">
                    {page.company.address && <span className="flex items-center gap-1"><MapPin className="h-3.5 w-3.5" />{page.company.address}</span>}
                    {page.company.phone && <span className="flex items-center gap-1"><Phone className="h-3.5 w-3.5" />{page.company.phone}</span>}
                </div>
            </header>

            {!page.accepting || page.services.length === 0 || page.staff.length === 0 || page.openDays.length === 0 ? (
                <div className={`${card} text-center text-sm text-foreground-muted`}>{t("unavailable")}</div>
            ) : (
                <>
                    {step(1, t("steps.service"), (
                        <ul className="space-y-2">
                            {page.services.map(s => (
                                <li key={s.id}>
                                    <button type="button" onClick={() => pickService(s.id)} className={choice(s.id === serviceId)}>
                                        <span className="flex items-baseline justify-between gap-3">
                                            <span className="font-medium">{s.name}</span>
                                            <span className="shrink-0 text-sm font-semibold">{money(s.price)}</span>
                                        </span>
                                        <span className="mt-0.5 flex items-center gap-1 text-xs text-foreground-muted">
                                            <Clock className="h-3 w-3" /> {t("minutes", { minutes: s.duration })}
                                            {s.description && <> · {s.description}</>}
                                        </span>
                                    </button>
                                </li>
                            ))}
                        </ul>
                    ))}

                    {serviceId && page.staff.length > 1 && step(2, t("steps.staff"), (
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                            <button type="button" onClick={() => pickStaff(ANYONE)} className={choice(staffId === ANYONE)}>
                                <span className="font-medium">{t("anyone")}</span>
                                <span className="block text-xs text-foreground-muted">{t("anyoneHint")}</span>
                            </button>
                            {page.staff.map(s => (
                                <button key={s.id} type="button" onClick={() => pickStaff(s.id)} className={choice(staffId === s.id)}>
                                    <span className="flex items-center gap-2 font-medium"><User className="h-4 w-4 text-foreground-muted" />{s.name}</span>
                                </button>
                            ))}
                        </div>
                    ))}

                    {serviceId && staffId !== null && step(page.staff.length > 1 ? 3 : 2, t("steps.when"), (
                        <div className="space-y-4">
                            <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
                                {days.map(d => (
                                    <button key={d} type="button" onClick={() => pickDate(d)}
                                        className={`flex w-16 shrink-0 flex-col items-center rounded-xl border py-2 text-xs transition-colors cursor-pointer ${d === date
                                            ? "border-primary bg-primary text-white"
                                            : "border-border bg-background hover:border-primary/50"}`}>
                                        <span className="capitalize">{formatDay(d, { weekday: "short" })}</span>
                                        <span className="text-lg font-semibold">{formatDay(d, { day: "numeric" })}</span>
                                        <span className="capitalize">{formatDay(d, { month: "short" })}</span>
                                    </button>
                                ))}
                            </div>
                            {date && (times === null ? (
                                <div className="h-10 animate-pulse rounded-lg bg-border" />
                            ) : times.length === 0 ? (
                                <p className="text-sm text-foreground-muted">{t("noTimes")}</p>
                            ) : (
                                <div className="grid grid-cols-4 gap-2 sm:grid-cols-6">
                                    {times.map(tm => (
                                        <button key={tm} type="button" onClick={() => setTime(tm)}
                                            className={`rounded-lg border py-2 text-sm font-medium tabular-nums transition-colors cursor-pointer ${tm === time
                                                ? "border-primary bg-primary text-white"
                                                : "border-border bg-background hover:border-primary/50"}`}>
                                            {tm}
                                        </button>
                                    ))}
                                </div>
                            ))}
                        </div>
                    ))}

                    {time && service && date && step(page.staff.length > 1 ? 4 : 3, t("steps.details"), (
                        <form onSubmit={handleBook} className="space-y-3">
                            <p className="rounded-lg bg-background px-3 py-2 text-sm">
                                <Check className="mr-1 inline h-4 w-4 text-primary" />
                                <span className="first-letter:uppercase">
                                    {service.name} · {staffName} · {formatDay(date, { weekday: "long", day: "numeric", month: "long" })}, {time}
                                </span>
                            </p>
                            <input className={input} placeholder={t("fields.name")} autoComplete="name" required maxLength={120}
                                value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} />
                            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                                <input className={input} placeholder={t("fields.phone")} type="tel" autoComplete="tel" maxLength={30}
                                    value={form.phone} onChange={e => setForm({ ...form, phone: e.target.value })} />
                                <input className={input} placeholder={t("fields.email")} type="email" autoComplete="email"
                                    value={form.email} onChange={e => setForm({ ...form, email: e.target.value })} />
                            </div>
                            <textarea className={input} placeholder={t("fields.notes")} rows={2} maxLength={500}
                                value={form.notes} onChange={e => setForm({ ...form, notes: e.target.value })} />
                            {/* honeypot: hidden from people, bots fill it */}
                            <input tabIndex={-1} autoComplete="off" aria-hidden="true" className="hidden" name="website"
                                value={form.website} onChange={e => setForm({ ...form, website: e.target.value })} />
                            <p className="text-xs text-foreground-muted">{t("contactHint")}</p>
                            <button type="submit" disabled={isBooking}
                                className="w-full rounded-lg bg-primary px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-primary-hover disabled:opacity-50 cursor-pointer">
                                {isBooking ? t("booking") : t("confirm", { price: money(service.price) })}
                            </button>
                        </form>
                    ))}
                </>
            )}
        </>,
    )
}
