'use client'

import { useCallback, useEffect, useState } from "react"
import { useFormatter, useTranslations } from "next-intl"
import { Copy, KeyRound, LogOut, MessageCircle, Search, ShieldCheck, X } from "lucide-react"
import { toast } from "sonner"
import Logo from "@/components/Logo"
import NotFoundView from "@/components/NotFoundView"
import Pagination from "@/components/ui/Pagination"
import { useApiError } from "@/lib/apiError"

type Overview = {
    companies: number; newLast30Days: number; mrr: number
    trialsEndingIn7Days: number; trialsExpired: number
    byStatus: Record<string, number>; activeByPlan: Record<string, number>
}
type Company = {
    id: string; name: string; createdAt: string; ownerName: string | null; ownerEmail: string | null
    staffCount: number; planId: string | null; status: string | null
    trialEndsAt: string | null; currentPeriodEnd: string | null
}
type AuditEntry = { adminEmail: string; action: string; companyName: string | null; details: Record<string, unknown>; ip: string | null; createdAt: string }
type FeedbackEntry = { companyName: string; userName: string; userEmail: string; page: string; message: string; createdAt: string }
type Phase = "loading" | "notfound" | "code" | "ready"

const PLANS = ["SOLO", "TEAM", "BUSINESS"]
const STATUSES = ["TRIALING", "ACTIVE", "PAST_DUE", "CANCELED"]
const PAGE_SIZE = 20

// Admin calls skip apiFetch on purpose: no redirect to /login, and every call carries the admin header.
async function adminFetch(path: string, init: RequestInit = {}) {
    const res = await fetch(path, {
        ...init,
        credentials: "same-origin",
        headers: { "Content-Type": "application/json", "X-Bizly-Admin": "1", ...init.headers },
    })
    const data = res.status === 204 ? null : await res.json().catch(() => null)
    return { status: res.status, data }
}

const dateOnly = (iso: string | null) => (iso ? iso.slice(0, 10) : "")
const plusDays = (n: number) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10)

export default function AdminPage() {
    const t = useTranslations("admin")
    const format = useFormatter()
    const apiError = useApiError()
    const [phase, setPhase] = useState<Phase>("loading")
    const [code, setCode] = useState("")
    const [busy, setBusy] = useState(false)
    const [overview, setOverview] = useState<Overview | null>(null)
    const [companies, setCompanies] = useState<{ items: Company[]; total: number }>({ items: [], total: 0 })
    const [audit, setAudit] = useState<AuditEntry[]>([])
    const [feedback, setFeedback] = useState<{ items: FeedbackEntry[]; total: number }>({ items: [], total: 0 })
    const [query, setQuery] = useState("")
    const [page, setPage] = useState(1)
    const [editing, setEditing] = useState<Company | null>(null)

    // any 401 from the admin API means the 2FA window closed: ask for the code again
    const handle = useCallback((r: { status: number; data: unknown }) => {
        if (r.status === 404) setPhase("notfound")
        else if (r.status === 401) setPhase("code")
        return r.status === 200
    }, [])

    const load = useCallback(async () => {
        const [o, c, a, f] = await Promise.all([
            adminFetch("/api/v1/admin/overview"),
            adminFetch(`/api/v1/admin/companies?${new URLSearchParams({ q: query, page: String(page), limit: String(PAGE_SIZE) })}`),
            adminFetch("/api/v1/admin/audit?limit=15"),
            adminFetch("/api/v1/admin/feedback?limit=50"),
        ])
        if (!handle(o)) return
        setOverview(o.data as Overview)
        if (c.status === 200) setCompanies(c.data as { items: Company[]; total: number })
        if (a.status === 200) setAudit((a.data as { items: AuditEntry[] }).items)
        if (f.status === 200) setFeedback(f.data as { items: FeedbackEntry[]; total: number })
        setPhase("ready")
    }, [query, page, handle])

    useEffect(() => {
        const id = setTimeout(() => { void load() }, query ? 300 : 0)
        return () => clearTimeout(id)
    }, [load, query])

    async function verify(e: React.FormEvent) {
        e.preventDefault()
        setBusy(true)
        const r = await adminFetch("/api/v1/admin/verify", { method: "POST", body: JSON.stringify({ code }) })
        setBusy(false)
        setCode("")
        if (r.status === 204) { void load(); return }
        if (r.status === 404) { setPhase("notfound"); return }
        toast.error(apiError(r.data, t("codeFailed")))
    }

    async function closeAdmin() {
        await adminFetch("/api/v1/admin/logout", { method: "POST" })
        setPhase("code")
    }

    if (phase === "loading") return <main className="min-h-screen bg-background" />

    // e.g. the session ended while the page was open: same page as any unknown URL
    if (phase === "notfound") return <NotFoundView loggedIn />

    if (phase === "code") {
        return (
            <main className="flex min-h-screen items-center justify-center bg-background p-4">
                <form onSubmit={verify} className="w-full max-w-sm rounded-2xl border border-border bg-surface p-8">
                    <ShieldCheck className="h-8 w-8 text-primary" />
                    <h1 className="mt-4 font-display text-2xl font-bold text-foreground">{t("codeTitle")}</h1>
                    <p className="mt-1 text-sm text-foreground-muted">{t("codeHint")}</p>
                    <input value={code} onChange={e => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                        inputMode="numeric" autoComplete="one-time-code" autoFocus aria-label={t("codeTitle")}
                        className="mt-6 w-full rounded-xl border border-border bg-background px-4 py-3 text-center font-mono text-2xl tracking-[0.5em] text-foreground focus:border-primary focus:outline-none" />
                    <button disabled={busy || code.length !== 6}
                        className="mt-4 w-full rounded-xl bg-primary py-3 font-semibold text-white transition hover:bg-primary-hover disabled:opacity-50 cursor-pointer">
                        {t("codeSubmit")}
                    </button>
                </form>
            </main>
        )
    }

    const money = (v: number) => format.number(v, { style: "currency", currency: "BRL" })
    const kpis = overview ? [
        [t("kpi.mrr"), money(overview.mrr)],
        [t("kpi.active"), overview.byStatus.ACTIVE ?? 0],
        [t("kpi.trialing"), overview.byStatus.TRIALING ?? 0],
        [t("kpi.trialsEnding"), overview.trialsEndingIn7Days],
        [t("kpi.trialsExpired"), overview.trialsExpired],
        [t("kpi.companies"), overview.companies],
        [t("kpi.new30"), overview.newLast30Days],
        [t("kpi.pastDue"), (overview.byStatus.PAST_DUE ?? 0) + (overview.byStatus.CANCELED ?? 0)],
    ] : []

    return (
        <main className="min-h-screen bg-background pb-16">
            <header className="border-b border-border bg-surface">
                <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4">
                    <span className="flex items-center gap-3"><Logo className="text-xl" /><span className="rounded-full bg-red-500/10 px-2 py-0.5 text-xs font-semibold text-red-600 dark:text-red-400">{t("badge")}</span></span>
                    <button onClick={closeAdmin} className="flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm text-foreground-muted hover:bg-background hover:text-foreground cursor-pointer">
                        <LogOut className="h-4 w-4" /> {t("close")}
                    </button>
                </div>
            </header>

            <div className="mx-auto max-w-6xl space-y-8 px-4 pt-8">
                <section className="grid grid-cols-2 gap-3 md:grid-cols-4">
                    {kpis.map(([label, value]) => (
                        <div key={String(label)} className="rounded-xl border border-border bg-surface p-4">
                            <p className="text-sm text-foreground-muted">{label}</p>
                            <p className="mt-1 font-display text-2xl font-bold text-foreground">{value}</p>
                        </div>
                    ))}
                </section>
                {overview && Object.keys(overview.activeByPlan).length > 0 && (
                    <p className="text-sm text-foreground-muted">
                        {t("activeByPlan")}: {PLANS.map(p => `${t(`plans.${p}`)} ${overview.activeByPlan[p] ?? 0}`).join(" · ")}
                    </p>
                )}

                <section className="overflow-hidden rounded-xl border border-border bg-surface">
                    <div className="flex items-center gap-2 border-b border-border p-3">
                        <Search className="ml-2 h-4 w-4 text-foreground-muted" />
                        <input value={query} onChange={e => { setQuery(e.target.value); setPage(1) }} placeholder={t("search")}
                            className="w-full bg-transparent py-1.5 text-sm text-foreground outline-none" />
                    </div>
                    <div className="overflow-x-auto">
                        <table className="w-full text-left text-sm">
                            <thead className="bg-background/50 text-foreground-muted">
                                <tr>{["company", "owner", "plan", "until", "staff", ""].map(c => <th key={c} className="px-4 py-3 font-medium">{c && t(`cols.${c}`)}</th>)}</tr>
                            </thead>
                            <tbody className="divide-y divide-border">
                                {companies.items.map(c => (
                                    <tr key={c.id} className="hover:bg-background/50">
                                        <td className="px-4 py-3 font-medium text-foreground">{c.name}<span className="block text-xs font-normal text-foreground-muted">{format.dateTime(new Date(c.createdAt), { dateStyle: "short" })}</span></td>
                                        <td className="px-4 py-3 text-foreground">{c.ownerName}<span className="block text-xs text-foreground-muted">{c.ownerEmail}</span></td>
                                        <td className="px-4 py-3 text-foreground">{c.planId ? t(`plans.${c.planId}`) : "—"}<span className="block text-xs text-foreground-muted">{c.status ? t(`status.${c.status}`) : ""}</span></td>
                                        <td className="px-4 py-3 text-foreground-muted">{dateOnly(c.status === "TRIALING" ? c.trialEndsAt : c.currentPeriodEnd) || "—"}</td>
                                        <td className="px-4 py-3 text-foreground-muted">{c.staffCount}</td>
                                        <td className="px-4 py-3 text-right">
                                            <button onClick={() => setEditing(c)} className="rounded-lg border border-border px-3 py-1.5 text-sm font-medium text-foreground hover:bg-background cursor-pointer">{t("edit")}</button>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                    <Pagination page={page} totalPages={Math.max(1, Math.ceil(companies.total / PAGE_SIZE))} onChange={setPage}
                        summary={t("total", { count: companies.total })} />
                </section>

                <PasswordLink onAuthLost={() => setPhase("code")} onDone={() => void load()} />

                <section>
                    <h2 className="font-display text-lg font-bold text-foreground">{t("feedbackTitle", { count: feedback.total })}</h2>
                    {feedback.items.length === 0 ? (
                        <p className="mt-3 rounded-xl border border-dashed border-border px-4 py-6 text-center text-sm text-foreground-muted">{t("feedbackEmpty")}</p>
                    ) : (
                        <ul className="mt-3 divide-y divide-border rounded-xl border border-border bg-surface text-sm">
                            {feedback.items.map((f, i) => (
                                <li key={i} className="px-4 py-3">
                                    <p className="whitespace-pre-wrap text-foreground">{f.message}</p>
                                    <p className="mt-1.5 text-xs text-foreground-muted">
                                        {f.userName} ({f.userEmail}) · {f.companyName}{f.page ? ` · ${f.page}` : ""} · {format.dateTime(new Date(f.createdAt), { dateStyle: "short", timeStyle: "short" })}
                                    </p>
                                </li>
                            ))}
                        </ul>
                    )}
                </section>

                <section>
                    <h2 className="font-display text-lg font-bold text-foreground">{t("auditTitle")}</h2>
                    <ul className="mt-3 divide-y divide-border rounded-xl border border-border bg-surface text-sm">
                        {audit.map((e, i) => (
                            <li key={i} className="flex flex-wrap justify-between gap-2 px-4 py-2.5">
                                <span className="text-foreground">{t(`actions.${e.action}`)}{e.companyName ? ` · ${e.companyName}` : ""}{typeof e.details?.reason === "string" ? ` · “${e.details.reason}”` : ""}</span>
                                <span className="text-foreground-muted">{format.dateTime(new Date(e.createdAt), { dateStyle: "short", timeStyle: "short" })} · {e.ip}</span>
                            </li>
                        ))}
                    </ul>
                </section>
            </div>

            {editing && <EditDialog company={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); void load() }} onAuthLost={() => setPhase("code")} />}
        </main>
    )
}

function EditDialog({ company, onClose, onSaved, onAuthLost }: { company: Company; onClose: () => void; onSaved: () => void; onAuthLost: () => void }) {
    const t = useTranslations("admin")
    const apiError = useApiError()
    const [form, setForm] = useState({
        planId: company.planId ?? "SOLO",
        status: company.status ?? "ACTIVE",
        trialEndsAt: dateOnly(company.trialEndsAt),
        currentPeriodEnd: dateOnly(company.currentPeriodEnd),
        reason: "",
    })
    const [busy, setBusy] = useState(false)
    const field = "w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none"

    async function save(e: React.FormEvent) {
        e.preventDefault()
        setBusy(true)
        const r = await adminFetch(`/api/v1/admin/companies/${company.id}/subscription`, {
            method: "PATCH",
            body: JSON.stringify({ ...form, trialEndsAt: form.trialEndsAt || null, currentPeriodEnd: form.currentPeriodEnd || null }),
        })
        setBusy(false)
        if (r.status === 204) { toast.success(t("saved")); onSaved(); return }
        if (r.status === 401) { onAuthLost(); return }
        toast.error(apiError(r.data, t("saveFailed")))
    }

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
            <form onSubmit={save} className="w-full max-w-md space-y-4 rounded-2xl border border-border bg-surface p-6 shadow-2xl">
                <div className="flex items-start justify-between">
                    <div>
                        <h3 className="text-lg font-semibold text-foreground">{company.name}</h3>
                        <p className="text-sm text-foreground-muted">{company.ownerEmail}</p>
                    </div>
                    <button type="button" onClick={onClose} aria-label={t("cancel")} className="text-foreground-muted hover:text-foreground cursor-pointer"><X className="h-5 w-5" /></button>
                </div>
                <button type="button" onClick={() => setForm({ ...form, planId: "SOLO", status: "ACTIVE", currentPeriodEnd: plusDays(30), reason: form.reason || t("quickReason") })}
                    className="w-full rounded-lg border border-dashed border-primary px-3 py-2 text-sm font-medium text-primary hover:bg-primary-light cursor-pointer">
                    {t("quickSolo")}
                </button>
                <div className="grid grid-cols-2 gap-3">
                    <label className="text-sm text-foreground-muted">{t("cols.plan")}
                        <select value={form.planId} onChange={e => setForm({ ...form, planId: e.target.value })} className={`mt-1 ${field}`}>
                            {PLANS.map(p => <option key={p} value={p}>{t(`plans.${p}`)}</option>)}
                        </select>
                    </label>
                    <label className="text-sm text-foreground-muted">{t("statusLabel")}
                        <select value={form.status} onChange={e => setForm({ ...form, status: e.target.value })} className={`mt-1 ${field}`}>
                            {STATUSES.map(s => <option key={s} value={s}>{t(`status.${s}`)}</option>)}
                        </select>
                    </label>
                    <label className="text-sm text-foreground-muted">{t("trialEnds")}
                        <input type="date" value={form.trialEndsAt} onChange={e => setForm({ ...form, trialEndsAt: e.target.value })} className={`mt-1 ${field}`} />
                    </label>
                    <label className="text-sm text-foreground-muted">{t("periodEnds")}
                        <input type="date" value={form.currentPeriodEnd} onChange={e => setForm({ ...form, currentPeriodEnd: e.target.value })} className={`mt-1 ${field}`} />
                    </label>
                </div>
                <label className="block text-sm text-foreground-muted">{t("reason")}
                    <textarea required minLength={3} maxLength={500} rows={2} value={form.reason} onChange={e => setForm({ ...form, reason: e.target.value })} className={`mt-1 ${field}`} />
                </label>
                <div className="flex justify-end gap-2">
                    <button type="button" onClick={onClose} className="rounded-lg px-4 py-2 text-sm text-foreground-muted hover:bg-background cursor-pointer">{t("cancel")}</button>
                    <button disabled={busy} className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-white hover:bg-primary-hover disabled:opacity-50 cursor-pointer">{t("save")}</button>
                </div>
            </form>
        </div>
    )
}

// One-time link for a user who forgot the password (there is no e-mail yet): the admin sends it by WhatsApp.
function PasswordLink({ onAuthLost, onDone }: { onAuthLost: () => void; onDone: () => void }) {
    const t = useTranslations("admin.passwordLink")
    const format = useFormatter()
    const apiError = useApiError()
    const [form, setForm] = useState({ email: "", reason: "" })
    const [busy, setBusy] = useState(false)
    const [link, setLink] = useState<{ url: string; name: string; expiresAt: string } | null>(null)
    const field = "w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none"

    async function create(e: React.FormEvent) {
        e.preventDefault()
        setBusy(true)
        const r = await adminFetch("/api/v1/admin/password-reset", { method: "POST", body: JSON.stringify(form) })
        setBusy(false)
        if (r.status === 401) { onAuthLost(); return }
        if (r.status !== 201) { toast.error(apiError(r.data, t("failed"))); return }
        const d = r.data as { token: string; name: string; expiresAt: string }
        setLink({ url: `${window.location.origin}/reset/${d.token}`, name: d.name, expiresAt: d.expiresAt })
        setForm({ email: "", reason: "" })
        onDone()
    }

    const message = link && t("message", { name: link.name.split(" ")[0], link: link.url })

    return (
        <section className="rounded-xl border border-border bg-surface p-5">
            <h2 className="flex items-center gap-2 font-display text-lg font-bold text-foreground"><KeyRound className="h-5 w-5 text-primary" /> {t("title")}</h2>
            <p className="mt-1 text-sm text-foreground-muted">{t("hint")}</p>
            <form onSubmit={create} className="mt-4 grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
                <label className="text-sm text-foreground-muted">{t("email")}
                    <input type="email" required value={form.email} onChange={e => setForm({ ...form, email: e.target.value })} className={`mt-1 ${field}`} />
                </label>
                <label className="text-sm text-foreground-muted">{t("reason")}
                    <input required minLength={3} maxLength={500} value={form.reason} placeholder={t("reasonPlaceholder")}
                        onChange={e => setForm({ ...form, reason: e.target.value })} className={`mt-1 ${field}`} />
                </label>
                <button disabled={busy} className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-white hover:bg-primary-hover disabled:opacity-50 cursor-pointer">{t("create")}</button>
            </form>
            {link && message && (
                <div className="mt-4 rounded-lg border border-primary/30 bg-primary-light p-4 text-sm">
                    <p className="text-foreground">{t("ready", { name: link.name, until: format.dateTime(new Date(link.expiresAt), { dateStyle: "short", timeStyle: "short" }) })}</p>
                    <p className="mt-2 break-all font-mono text-xs text-foreground">{link.url}</p>
                    <div className="mt-3 flex flex-wrap gap-2">
                        <button type="button" onClick={() => navigator.clipboard.writeText(message).then(() => toast.success(t("copied")))}
                            className="flex items-center gap-1.5 rounded-lg border border-border bg-surface px-3 py-1.5 font-medium text-foreground hover:bg-background cursor-pointer">
                            <Copy className="h-4 w-4" /> {t("copy")}
                        </button>
                        <a href={`https://wa.me/?text=${encodeURIComponent(message)}`} target="_blank" rel="noopener noreferrer"
                            className="flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 font-medium text-white hover:bg-emerald-700">
                            <MessageCircle className="h-4 w-4" /> {t("whatsapp")}
                        </a>
                    </div>
                </div>
            )}
        </section>
    )
}
