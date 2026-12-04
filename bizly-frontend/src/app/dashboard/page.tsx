'use client'

import { useEffect, useMemo, useState } from "react"
import Link from "next/link"
import { Users, TrendingUp, Wallet, Phone, MessageCircle, CalendarPlus, ArrowRight, StickyNote, Check, X, BellRing, Smartphone } from "lucide-react"
import { useLocale, useTranslations } from "next-intl"
import { toast } from "sonner"
import { apiFetch } from "@/lib/api"
import { useApiError } from "@/lib/apiError"
import { whatsappNumber } from "@/lib/whatsapp"
import { useSession } from "@/components/Session"
import Reminders from "./_components/Reminders"
import { IOSInstallSteps, useDeviceEnv, usePush } from "@/components/ThisDevice"
import { promptInstall, useCanInstall } from "@/lib/install"
import StatusBadge from "./schedule/_components/StatusBadge"
import { isInactive, type Appointment, type AppointmentStatus } from "./schedule/_components/types"

type Money = { revenue: number; expenses: number; profit: number }

type Stats = {
    clients: number
    appointmentsToday: number
    currency: string
    today: string // YYYY-MM-DD, business time zone
    now: string   // HH:MM, business time zone
    // null for STAFF: the API doesn't send them the business's money
    finance: { today: Money; month: Money; expectedToday: number; awaitingToday: number; awaitingTodayCount: number } | null
    setup?: Setup // first steps; managers only
}
type Setup = { services: boolean; team: boolean; booking: boolean; appointment: boolean }

type StatCard = { label: string; value: string; detail?: string; icon: typeof Users; tone?: "negative" }
type Scope = "mine" | "team"

const toMin = (hhmm: string) => { const [h, m] = hhmm.split(":").map(Number); return h * 60 + m }
const fromMin = (m: number) => `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`
const addDays = (iso: string, n: number) => {
    const d = new Date(iso + "T12:00:00Z")
    d.setUTCDate(d.getUTCDate() + n)
    return d.toISOString().slice(0, 10)
}
const isOpen = (a: Appointment) => a.status === "SCHEDULED" || a.status === "CONFIRMED"

export default function Dashboard() {
    const t = useTranslations("dashboard")
    const tSchedule = useTranslations("schedule")
    const tCommon = useTranslations("common")
    const apiError = useApiError()
    const locale = useLocale()
    const { me, isManager } = useSession()

    const [stats, setStats] = useState<Stats | null>(null)
    const [appointments, setAppointments] = useState<Appointment[] | null>(null)
    const [fetchedAt, setFetchedAt] = useState(0)
    const [clock, setClock] = useState(0) // ticks every minute so "now" moves
    const [scope, setScope] = useState<Scope | null>(null) // null = pick from the data
    const [busy, setBusy] = useState<string | null>(null)

    useEffect(() => {
        let ignore = false
        ;(async () => {
            try {
                const statsRes = await apiFetch("/api/v1/dashboard/stats")
                if (!statsRes.ok) throw new Error()
                const s: Stats = await statsRes.json()
                const res = await apiFetch(`/api/v1/appointments?start=${s.today}&end=${addDays(s.today, 1)}`)
                const list: Appointment[] = res.ok ? await res.json() : []
                if (ignore) return
                setStats(s)
                setFetchedAt(Date.now())
                setAppointments(list)
            } catch {
                if (ignore) return
                toast.error(t("loadFailed"))
                setAppointments([])
            }
        })()
        return () => { ignore = true }
    }, [t])
    useEffect(() => {
        const id = setInterval(() => setClock(Date.now()), 60_000)
        return () => clearInterval(id)
    }, [])

    // the business's current time: what the API said, plus the minutes since
    const nowMin = stats ? toMin(stats.now) + Math.floor(((clock || fetchedAt) - fetchedAt) / 60_000) : 0

    const today = stats?.today ?? ""
    const tomorrow = today ? addDays(today, 1) : ""
    const all = useMemo(() => appointments ?? [], [appointments])
    const hasMine = !!me && all.some(a => a.date === today && a.staffId === me.id)
    const hasOthers = !!me && all.some(a => a.date === today && a.staffId !== me.id)
    // start on your own day when you have one; otherwise the team's
    const view: Scope = scope ?? (hasMine ? "mine" : "team")
    const inScope = (a: Appointment) => view === "team" || a.staffId === me?.id

    const day = all.filter(a => a.date === today && inScope(a))
    const live = day.filter(a => !isInactive(a.status))
    const next = live.find(a => isOpen(a) && toMin(a.endTime) > nowMin) ?? null
    const ongoing = next && toMin(next.time) <= nowMin
    const pending = live.filter(a => isOpen(a) && toMin(a.endTime) <= nowMin)
    const done = live.filter(a => a.status === "COMPLETED").length
    const lastEnd = live.length ? fromMin(Math.max(...live.map(a => toMin(a.endTime)))) : null
    const tomorrowList = all.filter(a => a.date === tomorrow && inScope(a) && !isInactive(a.status))

    async function setStatus(apt: Appointment, status: AppointmentStatus) {
        setBusy(apt.id)
        try {
            const res = await apiFetch(`/api/v1/appointments/${apt.id}/status`, { method: "PATCH", body: JSON.stringify({ status }) })
            const data = await res.json()
            if (!res.ok) return void toast.error(apiError(data, tCommon("unexpectedError")))
            setAppointments(list => list?.map(a => (a.id === data.id ? data : a)) ?? null)
            toast.success(tSchedule("statusChanged", { name: apt.clientName, status: tSchedule(`status.${status}`).toLowerCase() }))
        } catch {
            toast.error(tCommon("unexpectedError"))
        } finally {
            setBusy(null)
        }
    }
    const inText = (m: number) => m < 60 ? t("next.in", { minutes: m }) : t("next.inHours", { hours: Math.floor(m / 60), minutes: m % 60 })
    // quick actions only on your own appointments (managers: everyone's); the schedule handles the rest
    const canAct = (a: Appointment) => isManager || a.staffId === me?.id

    const count = new Intl.NumberFormat(locale)
    const money = new Intl.NumberFormat(locale, { style: "currency", currency: stats?.currency || "BRL" })
    const finance = stats?.finance
    const firstName = me?.name.split(" ")[0] ?? ""
    const greeting = !stats ? "" : nowMin < 12 * 60 ? t("greeting.morning", { name: firstName })
        : nowMin < 18 * 60 ? t("greeting.afternoon", { name: firstName }) : t("greeting.evening", { name: firstName })
    const dateLabel = today ? new Date(today + "T12:00:00Z").toLocaleDateString(locale, { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }) : ""

    const statCards: StatCard[] = [{ label: t("stats.clients"), value: stats ? count.format(stats.clients) : "—", icon: Users }]
    if (finance) {
        statCards.push(
            {
                label: t("stats.revenueToday"),
                value: money.format(finance.today.revenue),
                detail: [
                    finance.expectedToday > 0 ? t("stats.expectedToday", { amount: money.format(finance.expectedToday) }) : "",
                    finance.awaitingTodayCount > 0 ? t("stats.awaitingToday", { count: finance.awaitingTodayCount, amount: money.format(finance.awaitingToday) }) : "",
                ].filter(Boolean).join(" · ") || undefined,
                icon: TrendingUp,
            },
            {
                label: t("stats.profitMonth"),
                value: money.format(finance.month.profit),
                detail: t("stats.profitMonthDetail", { revenue: money.format(finance.month.revenue), expenses: money.format(finance.month.expenses) }),
                icon: Wallet,
                tone: finance.month.profit < 0 ? "negative" : undefined,
            },
        )
    }

    // the day as rows: appointments, free gaps (only for one person's day) and the "now" marker
    type Row = { kind: "apt"; apt: Appointment } | { kind: "free"; from: string; to: string } | { kind: "now" }
    const rows: Row[] = []
    let nowPlaced = false
    let cursor: number | null = null
    for (const apt of day) {
        const start = toMin(apt.time)
        if (view === "mine" && cursor !== null && !isInactive(apt.status) && start - cursor >= 30) {
            rows.push({ kind: "free", from: fromMin(cursor), to: apt.time })
        }
        if (!nowPlaced && start > nowMin) { rows.push({ kind: "now" }); nowPlaced = true }
        rows.push({ kind: "apt", apt })
        if (!isInactive(apt.status)) cursor = Math.max(cursor ?? 0, toMin(apt.endTime))
    }
    if (!nowPlaced && day.length > 0 && stats) rows.push({ kind: "now" })

    const loading = appointments === null

    return (
        <div className="space-y-6">
            <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                    <h1 className="text-2xl font-bold tracking-tight text-foreground">{greeting || t("title")}</h1>
                    <p className="mt-1 text-foreground-muted first-letter:uppercase">{dateLabel}</p>
                </div>
                {hasMine && hasOthers && (
                    <div role="group" aria-label={t("scope.label")} className="inline-flex rounded-xl border border-border bg-surface p-1 text-sm">
                        {(["mine", "team"] as Scope[]).map(s => (
                            <button key={s} type="button" onClick={() => setScope(s)} aria-pressed={view === s}
                                className={`rounded-lg px-3 py-1.5 font-medium transition-colors cursor-pointer ${view === s ? "bg-primary text-white" : "text-foreground-muted hover:text-foreground"}`}>
                                {t(`scope.${s}`)}
                            </button>
                        ))}
                    </div>
                )}
            </div>

            {stats?.setup && me && <FirstSteps setup={stats.setup} companyId={me.company_id} />}
            <AppPrompt />
            {me && stats && <Reminders companyName={me.company_name ?? ""} currency={stats.currency} showStaff={isManager} />}

            {loading ? (
                <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
                    <div className="h-64 animate-pulse rounded-2xl bg-surface-muted" />
                    <div className="h-64 animate-pulse rounded-2xl bg-surface-muted" />
                </div>
            ) : (
                <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_360px] lg:grid-rows-[auto_1fr]">
                    {/* row 1 is only as tall as "next up": the tall day list (spanning both rows) puts its extra
                        height in row 2, so the numbers sit right under "next up" instead of after a gap */}
                    <div className="space-y-4 lg:col-start-1 lg:row-start-1">
                        {/* next up */}
                        <section className="rounded-2xl border border-border bg-surface p-5 shadow-sm sm:p-6">
                            <p className="text-sm font-medium text-foreground-muted">
                                {next ? (ongoing ? t("next.now") : t("next.title")) : t("next.title")}
                            </p>
                            {next ? (
                                <div className="mt-3">
                                    <div className="flex flex-wrap items-center gap-3">
                                        <span className="rounded-lg bg-highlight px-2.5 py-1 font-display text-3xl font-bold tabular-nums text-highlight-foreground">{next.time}</span>
                                        <span className="text-sm text-foreground-muted">
                                            {ongoing ? t("next.until", { time: next.endTime }) : inText(toMin(next.time) - nowMin)}
                                        </span>
                                    </div>
                                    <p className="mt-3 font-display text-xl font-bold text-ink">{next.clientName}</p>
                                    <p className="text-sm text-foreground-muted">
                                        {next.serviceName} · {tSchedule("minutes", { minutes: next.duration })}
                                        {view === "team" && next.staffName ? ` · ${next.staffName}` : ""}
                                    </p>
                                    {(next.clientNotes || next.notes) && (
                                        <p className="mt-3 flex gap-2 rounded-xl bg-amber-500/10 px-3 py-2 text-sm text-foreground">
                                            <StickyNote className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                                            <span>{[next.clientNotes, next.notes].filter(Boolean).join(" · ")}</span>
                                        </p>
                                    )}
                                    <div className="mt-4 flex flex-wrap gap-2">
                                        {canAct(next) && next.status === "SCHEDULED" && !ongoing && (
                                            <button type="button" disabled={busy === next.id} onClick={() => setStatus(next, "CONFIRMED")}
                                                className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-white hover:bg-primary-hover disabled:opacity-50 cursor-pointer">
                                                <Check className="h-4 w-4" />{tSchedule("statusAction.CONFIRMED")}
                                            </button>
                                        )}
                                        {canAct(next) && ongoing && (
                                            <button type="button" disabled={busy === next.id} onClick={() => setStatus(next, "COMPLETED")}
                                                className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-white hover:bg-primary-hover disabled:opacity-50 cursor-pointer">
                                                <Check className="h-4 w-4" />{tSchedule("statusAction.COMPLETED")}
                                            </button>
                                        )}
                                        {next.clientPhone && (
                                            <>
                                                <a href={`https://wa.me/${whatsappNumber(next.clientPhone, stats?.currency ?? "")}`} target="_blank" rel="noreferrer"
                                                    className="inline-flex items-center gap-1.5 rounded-xl border border-border px-4 py-2 text-sm font-medium text-foreground hover:bg-background">
                                                    <MessageCircle className="h-4 w-4 text-emerald-600" />{next.clientPhone}
                                                </a>
                                                <a href={`tel:${next.clientPhone.replace(/[^\d+]/g, "")}`} aria-label={t("next.call")} title={t("next.call")}
                                                    className="inline-flex items-center rounded-xl border border-border px-3 py-2 text-foreground hover:bg-background">
                                                    <Phone className="h-4 w-4" />
                                                </a>
                                            </>
                                        )}
                                    </div>
                                </div>
                            ) : (
                                <div className="mt-3">
                                    <p className="font-display text-xl font-bold text-ink">{live.length ? t("next.doneForToday") : t("next.free")}</p>
                                    <p className="mt-1 text-sm text-foreground-muted">
                                        {tomorrowList.length
                                            ? t("next.tomorrow", { count: tomorrowList.length, time: tomorrowList[0].time })
                                            : t("next.tomorrowFree")}
                                    </p>
                                    <Link href="/dashboard/schedule" className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-white hover:bg-primary-hover">
                                        <CalendarPlus className="h-4 w-4" />{t("next.book")}
                                    </Link>
                                </div>
                            )}
                        </section>

                        {/* past and still open */}
                        {pending.length > 0 && (
                            <section className="rounded-2xl border border-amber-500/30 bg-amber-500/5 p-5 sm:p-6">
                                <h2 className="font-semibold text-foreground">{t("pending.title", { count: pending.length })}</h2>
                                <p className="mt-0.5 text-sm text-foreground-muted">{t("pending.hint")}</p>
                                <ul className="mt-3 divide-y divide-border">
                                    {pending.map(a => (
                                        <li key={a.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2.5">
                                            <span className="w-12 font-mono text-sm tabular-nums text-foreground-muted">{a.time}</span>
                                            <span className="min-w-0 flex-1">
                                                <span className="block truncate font-medium text-foreground">{a.clientName}</span>
                                                <span className="block truncate text-xs text-foreground-muted">{a.serviceName}{view === "team" && a.staffName ? ` · ${a.staffName}` : ""}</span>
                                            </span>
                                            {canAct(a) ? (
                                                <span className="flex gap-2">
                                                    <button type="button" disabled={busy === a.id} onClick={() => setStatus(a, "COMPLETED")}
                                                        className="inline-flex items-center gap-1 rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-white hover:bg-primary-hover disabled:opacity-50 cursor-pointer">
                                                        <Check className="h-3.5 w-3.5" />{tSchedule("status.COMPLETED")}
                                                    </button>
                                                    <button type="button" disabled={busy === a.id} onClick={() => setStatus(a, "NO_SHOW")}
                                                        className="inline-flex items-center gap-1 rounded-lg border border-border px-3 py-1.5 text-xs font-medium text-foreground hover:bg-background disabled:opacity-50 cursor-pointer">
                                                        <X className="h-3.5 w-3.5" />{tSchedule("status.NO_SHOW")}
                                                    </button>
                                                </span>
                                            ) : <StatusBadge status={a.status} />}
                                        </li>
                                    ))}
                                </ul>
                            </section>
                        )}

                    </div>

                    {/* the day */}
                    <section className="rounded-2xl border border-border bg-surface p-5 shadow-sm sm:p-6 lg:col-start-2 lg:row-span-2 lg:row-start-1">
                        <div className="flex items-baseline justify-between gap-2">
                            <h2 className="font-semibold text-foreground">{t("day.title")}</h2>
                            <Link href="/dashboard/schedule" className="inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline">
                                {t("day.open")}<ArrowRight className="h-3.5 w-3.5" />
                            </Link>
                        </div>
                        <p className="mt-0.5 text-sm text-foreground-muted">
                            {live.length
                                ? t("day.summary", { count: live.length, done, end: lastEnd ?? "" })
                                : t("day.empty")}
                        </p>
                        {rows.length > 0 && (
                            <ol className="mt-4 space-y-1.5">
                                {rows.map((row, i) => {
                                    if (row.kind === "now") {
                                        return (
                                            <li key={`now-${i}`} aria-label={t("day.nowLabel")} className="flex items-center gap-2 py-1">
                                                <span className="font-mono text-xs font-semibold tabular-nums text-primary">{fromMin(nowMin)}</span>
                                                <span className="h-px flex-1 bg-primary" />
                                            </li>
                                        )
                                    }
                                    if (row.kind === "free") {
                                        return (
                                            <li key={`free-${row.from}`} className="rounded-xl border border-dashed border-border px-3 py-2 text-xs text-foreground-muted">
                                                {t("day.free", { from: row.from, to: row.to })}
                                            </li>
                                        )
                                    }
                                    const a = row.apt
                                    const past = toMin(a.endTime) <= nowMin
                                    const off = isInactive(a.status)
                                    return (
                                        <li key={a.id} className={`flex items-center gap-3 rounded-xl px-3 py-2 ${a.id === next?.id ? "bg-primary/10" : "bg-background/60"} ${past || off ? "opacity-60" : ""}`}>
                                            <span className="w-11 shrink-0 font-mono text-sm font-semibold tabular-nums text-foreground">{a.time}</span>
                                            <span className="min-w-0 flex-1">
                                                <span className={`block truncate text-sm font-medium text-foreground ${off ? "line-through" : ""}`}>{a.clientName}</span>
                                                <span className="block truncate text-xs text-foreground-muted">
                                                    {a.serviceName}{view === "team" && a.staffName ? ` · ${a.staffName}` : ""}
                                                </span>
                                            </span>
                                            <StatusBadge status={a.status} />
                                        </li>
                                    )
                                })}
                            </ol>
                        )}
                        {tomorrowList.length > 0 && (
                            <p className="mt-4 border-t border-border pt-3 text-sm text-foreground-muted">
                                {t("day.tomorrow", { count: tomorrowList.length, time: tomorrowList[0].time })}
                            </p>
                        )}
                    </section>
                    {/* numbers: after the day on phones */}
                    <div className={`grid grid-cols-1 gap-4 lg:col-start-1 lg:row-start-2 ${statCards.length > 1 ? "sm:grid-cols-3" : ""}`}>
                        {statCards.map(card => (
                            <div key={card.label} className="rounded-2xl border border-border bg-surface p-5 shadow-sm">
                                <div className="flex items-center gap-2 text-sm font-medium text-foreground-muted">
                                    <card.icon className="h-4 w-4 text-primary" />{card.label}
                                </div>
                                <p className="mt-2 text-2xl font-bold text-foreground" style={card.tone === "negative" ? { color: "var(--chart-negative)" } : undefined}>{card.value}</p>
                                {card.detail && <p className="mt-0.5 text-xs text-foreground-muted">{card.detail}</p>}
                            </div>
                        ))}
                    </div>
                </div>
            )}
        </div>
    )
}

// The first steps of a new account. Done steps come from the data; "I work alone" and "hide" stay on this device.
const PROMPT_KEY = "bizly_app_prompt" // {until, dismissed}: "Not now" hides 7 days, the second time for good
const VISITS_KEY = "bizly_dash_visits"
const SNOOZE_MS = 7 * 24 * 60 * 60 * 1000

type PromptKind = "install" | "ios" | "push"

// One card that makes the panel more useful on this device: on a phone without the app, install it
// (on iPhone that's also the only way to get alerts); otherwise turn on alerts. From the second visit on.
function AppPrompt() {
    const push = usePush()
    const env = useDeviceEnv()
    const canInstall = useCanInstall()
    // opened from the installed icon: InstalledPushSheet (dashboard layout) asks instead
    if (!env || push.state === null || env.installed) return null
    let kind: PromptKind | null = null
    if (env.mobile && !env.installed && canInstall) kind = "install"
    else if (push.state === "needs-install") kind = "ios"
    else if (push.state === "off") kind = "push"
    if (!kind) return null
    return <AppPromptCard kind={kind} push={push} />
}

function readPrompt(): { until?: number; dismissed?: number } {
    try { return JSON.parse(localStorage.getItem(PROMPT_KEY) ?? "{}") } catch { return {} }
}

// visits to "Your day", counted once per browser session
function countVisit() {
    try {
        let visits = Number(localStorage.getItem(VISITS_KEY) ?? 0)
        if (!sessionStorage.getItem(VISITS_KEY)) {
            sessionStorage.setItem(VISITS_KEY, "1")
            localStorage.setItem(VISITS_KEY, String(++visits))
        }
        return visits
    } catch { return 0 }
}

function AppPromptCard({ kind, push }: { kind: PromptKind; push: ReturnType<typeof usePush> }) {
    const t = useTranslations("dashboard.push")
    const [visible, setVisible] = useState(() => {
        const visits = countVisit()
        const p = readPrompt()
        return visits >= 2 && (p.dismissed ?? 0) < 2 && (p.until ?? 0) < Date.now()
    })
    const [steps, setSteps] = useState(false)
    if (!visible) return null
    const later = () => {
        setVisible(false)
        const dismissed = (readPrompt().dismissed ?? 0) + 1
        try { localStorage.setItem(PROMPT_KEY, JSON.stringify({ dismissed, until: Date.now() + SNOOZE_MS })) } catch { /* storage blocked */ }
    }
    const primary = "rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-white hover:bg-primary-hover disabled:opacity-50 cursor-pointer"
    return (
        <section className="rounded-2xl border border-border bg-surface p-5 shadow-sm">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-highlight/25 text-primary dark:text-highlight">
                    {kind === "push" ? <BellRing className="h-5 w-5" /> : <Smartphone className="h-5 w-5" />}
                </span>
                <div className="min-w-0 flex-1">
                    <h2 className="font-semibold text-foreground">{kind === "push" ? t("title") : t("installTitle")}</h2>
                    <p className="mt-0.5 text-sm text-foreground-muted">{t(kind === "push" ? "text" : kind === "ios" ? "iosText" : "installText")}</p>
                </div>
                <div className="flex shrink-0 items-center gap-3">
                    <button type="button" onClick={later} className="text-sm text-foreground-muted hover:text-foreground cursor-pointer">{t("later")}</button>
                    {kind === "push" && (
                        <button type="button" disabled={push.busy} onClick={push.enable} className={primary}>{t("enable")}</button>
                    )}
                    {kind === "install" && (
                        <button type="button" onClick={() => promptInstall()} className={primary}>{t("install")}</button>
                    )}
                    {kind === "ios" && !steps && (
                        <button type="button" onClick={() => setSteps(true)} className={primary}>{t("howTo")}</button>
                    )}
                </div>
            </div>
            {kind === "ios" && steps && (
                <div className="mt-4 rounded-xl bg-background px-4 py-3 text-sm text-foreground">
                    <IOSInstallSteps />
                </div>
            )}
        </section>
    )
}

function FirstSteps({ setup, companyId }: { setup: Setup; companyId: string }) {
    const t = useTranslations("dashboard.setup")
    const key = `bizly_setup_${companyId}`
    const [local, setLocal] = useState<{ solo?: boolean; hidden?: boolean }>(() => {
        try { return JSON.parse(localStorage.getItem(key) ?? "{}") } catch { return {} }
    })
    const save = (v: typeof local) => {
        setLocal(v)
        try { localStorage.setItem(key, JSON.stringify(v)) } catch { /* storage blocked */ }
    }
    const steps = [
        { id: "services", done: setup.services, href: "/dashboard/services" },
        { id: "team", done: setup.team || !!local.solo, href: "/dashboard/team" },
        { id: "booking", done: setup.booking, href: "/dashboard/settings?tab=booking" },
        { id: "appointment", done: setup.appointment, href: "/dashboard/schedule" },
    ]
    const doneCount = steps.filter(s => s.done).length
    if (local.hidden || doneCount === steps.length) return null

    return (
        <section className="rounded-2xl border border-primary/30 bg-primary/5 p-5 sm:p-6">
            <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                    <h2 className="font-semibold text-foreground">{t("title")}</h2>
                    <p className="mt-0.5 text-sm text-foreground-muted">{t("progress", { done: doneCount, total: steps.length })}</p>
                </div>
                <button type="button" onClick={() => save({ ...local, hidden: true })} className="text-sm text-foreground-muted hover:text-foreground cursor-pointer">
                    {t("hide")}
                </button>
            </div>
            <ol className="mt-4 grid gap-2 sm:grid-cols-2">
                {steps.map(step => (
                    <li key={step.id} className={`flex items-start gap-3 rounded-xl border px-4 py-3 ${step.done ? "border-transparent bg-surface/60" : "border-border bg-surface"}`}>
                        <span className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full ${step.done ? "bg-primary text-white" : "border-2 border-border-strong"}`}>
                            {step.done && <Check className="h-3.5 w-3.5" />}
                        </span>
                        <span className="min-w-0 flex-1">
                            <span className={`block text-sm font-medium ${step.done ? "text-foreground-muted line-through" : "text-foreground"}`}>{t(`steps.${step.id}.title`)}</span>
                            {!step.done && (
                                <>
                                    <span className="mt-0.5 block text-xs text-foreground-muted">{t(`steps.${step.id}.hint`)}</span>
                                    <span className="mt-2 flex flex-wrap gap-3 text-sm">
                                        <Link href={step.href} className="font-medium text-primary hover:underline">{t(`steps.${step.id}.action`)}</Link>
                                        {step.id === "team" && (
                                            <button type="button" onClick={() => save({ ...local, solo: true })} className="text-foreground-muted hover:text-foreground cursor-pointer">
                                                {t("solo")}
                                            </button>
                                        )}
                                    </span>
                                </>
                            )}
                        </span>
                    </li>
                ))}
            </ol>
        </section>
    )
}
