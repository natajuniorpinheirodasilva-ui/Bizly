'use client'

import { useEffect, useState } from "react"
import { useLocale, useTranslations } from "next-intl"
import { toast } from "sonner"
import { Clock, Copy, Mail, MessageCircle, Percent, Plus, Trash, X } from "lucide-react"
import { apiFetch } from "@/lib/api"
import { useApiError } from "@/lib/apiError"
import { useSession, type Role } from "@/components/Session"
import RoleBadge from "@/components/RoleBadge"
import StaffScheduleModal from "./_components/StaffScheduleModal"
import { Field, inputClass, primaryButtonClass, secondaryButtonClass } from "../settings/_components/ui"

type Member = { id: string; name: string; email: string; role: Role; joined_at: string; commission_percent: number }
type Invitation = { id: string; email: string; role: Exclude<Role, "OWNER">; expires_at: string }
type Team = { members: Member[]; invitations: Invitation[]; max_staff: number | null }

const ASSIGNABLE: Exclude<Role, "OWNER">[] = ["STAFF", "ADMIN"]

export default function TeamPage() {
    const t = useTranslations("team")
    const tCommon = useTranslations("common")
    const locale = useLocale()
    const apiError = useApiError()
    const { me, isManager } = useSession()

    const [team, setTeam] = useState<Team | null>(null)
    const [companyName, setCompanyName] = useState("")
    const [inviteOpen, setInviteOpen] = useState(false)
    const [toRemove, setToRemove] = useState<Member | null>(null)
    const [commissionOf, setCommissionOf] = useState<Member | null>(null)
    const [scheduleOf, setScheduleOf] = useState<Member | null>(null)
    const isOwner = me?.role === "OWNER"
    const percentFormat = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 })

    useEffect(() => {
        let ignore = false
        async function load() {
            try {
                const [teamRes, companyRes] = await Promise.all([apiFetch("/api/v1/team"), apiFetch("/api/v1/settings/company")])
                if (ignore) return
                if (!teamRes.ok) {
                    toast.error(apiError(await teamRes.json().catch(() => null), t("loadFailed")))
                    return
                }
                setTeam(await teamRes.json())
                if (companyRes.ok) setCompanyName((await companyRes.json()).name)
            } catch {
                if (!ignore) toast.error(t("loadFailed"))
            }
        }
        load()
        return () => { ignore = true }
        // apiError/t only change with the language, which reloads the page
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [])

    async function changeRole(member: Member, role: Role) {
        const res = await apiFetch(`/api/v1/team/members/${member.id}`, { method: "PATCH", body: JSON.stringify({ role }) }).catch(() => null)
        if (!res?.ok) {
            toast.error(apiError(await res?.json().catch(() => null), tCommon("unexpectedError")))
            return
        }
        setTeam(prev => prev && { ...prev, members: prev.members.map(m => (m.id === member.id ? { ...m, role } : m)) })
        toast.success(t("roleChanged", { name: member.name, role: t(`roles.${role}`).toLowerCase() }))
    }

    async function removeMember(member: Member) {
        setToRemove(null)
        const res = await apiFetch(`/api/v1/team/members/${member.id}`, { method: "DELETE" }).catch(() => null)
        if (!res?.ok) {
            toast.error(apiError(await res?.json().catch(() => null), tCommon("unexpectedError")))
            return
        }
        setTeam(prev => prev && { ...prev, members: prev.members.filter(m => m.id !== member.id) })
        toast.success(t("removed", { name: member.name }))
    }

    async function revoke(invitation: Invitation) {
        const res = await apiFetch(`/api/v1/team/invitations/${invitation.id}`, { method: "DELETE" }).catch(() => null)
        if (!res?.ok) {
            toast.error(apiError(await res?.json().catch(() => null), tCommon("unexpectedError")))
            return
        }
        setTeam(prev => prev && { ...prev, invitations: prev.invitations.filter(i => i.id !== invitation.id) })
        toast.success(t("revoked"))
    }

    if (me && !isManager) return null // the API refuses anyway; staff don't see this page in the menu

    const used = team ? team.members.length + team.invitations.length : 0
    const formatDate = (iso: string) => new Date(iso).toLocaleDateString(locale, { day: "numeric", month: "short" })

    return (
        <main className="space-y-6">
            <header className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                    <h1 className="text-2xl font-bold tracking-tight text-foreground">{t("title")}</h1>
                    <p className="mt-1 text-sm text-foreground-muted">{t("subtitle")}</p>
                </div>
                <button onClick={() => setInviteOpen(true)} className={`${primaryButtonClass} flex items-center justify-center gap-2`}>
                    <Plus className="h-4 w-4" />
                    {t("invite")}
                </button>
            </header>

            {team && (
                <p className="text-sm text-foreground-muted">
                    {team.max_staff ? t("seats", { used, max: team.max_staff }) : t("seatsUnlimited", { used })}
                </p>
            )}

            <section className="overflow-hidden rounded-xl border border-border bg-surface shadow-sm">
                <h2 className="border-b border-border px-6 py-3 text-sm font-semibold text-foreground">{t("members")}</h2>
                {!team ? (
                    <div className="space-y-3 p-4">
                        {Array.from({ length: 2 }).map((_, i) => <div key={i} className="h-12 animate-pulse rounded-lg bg-border" />)}
                    </div>
                ) : (
                    <ul className="divide-y divide-border">
                        {team.members.map(m => {
                            const isYou = m.id === me?.id
                            const locked = m.role === "OWNER" || isYou
                            return (
                                <li key={m.id} className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:px-6">
                                    <div className="min-w-0 flex-1">
                                        <p className="truncate font-medium text-foreground">
                                            {m.name}
                                            {isYou && <span className="ml-2 rounded-full bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary">{t("you")}</span>}
                                        </p>
                                        <p className="truncate text-xs text-foreground-muted">{m.email}</p>
                                    </div>
                                    <div className="flex flex-wrap items-center gap-2">
                                        <button onClick={() => setScheduleOf(m)} aria-label={t("schedule.open", { name: m.name })} title={t("schedule.open", { name: m.name })}
                                            className="flex items-center gap-1 rounded-lg border border-border px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-background cursor-pointer">
                                            <Clock className="h-3.5 w-3.5 text-foreground-muted" aria-hidden="true" />
                                            <span className="hidden sm:inline">{t("schedule.button")}</span>
                                        </button>
                                        {isOwner ? (
                                            <button
                                                onClick={() => setCommissionOf(m)}
                                                aria-label={t("commission.editLabel", { name: m.name })}
                                                title={t("commission.editLabel", { name: m.name })}
                                                className="flex items-center gap-1 whitespace-nowrap rounded-lg border border-border px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-background cursor-pointer"
                                            >
                                                <Percent className="h-3.5 w-3.5 text-foreground-muted" aria-hidden="true" />
                                                {t("commission.value", { percent: percentFormat.format(m.commission_percent) })}
                                            </button>
                                        ) : (
                                            <span className="px-2 text-xs text-foreground-muted" title={t("commission.ownerOnly")}>
                                                {t("commission.value", { percent: percentFormat.format(m.commission_percent) })}
                                            </span>
                                        )}
                                        {locked ? (
                                            <RoleBadge role={m.role} />
                                        ) : (
                                            <select
                                                aria-label={t("roleLabel", { name: m.name })}
                                                value={m.role}
                                                onChange={e => changeRole(m, e.target.value as Role)}
                                                className="rounded-lg border border-border bg-background px-2 py-1.5 text-xs text-foreground focus:border-primary focus:outline-none sm:px-3 sm:text-sm"
                                            >
                                                {ASSIGNABLE.map(r => <option key={r} value={r}>{t(`roles.${r}`)}</option>)}
                                            </select>
                                        )}
                                        {!locked && (
                                            <button onClick={() => setToRemove(m)} aria-label={t("removeLabel", { name: m.name })}
                                                className="ml-auto rounded-md p-2 text-red-500 transition-colors hover:bg-red-500/10 cursor-pointer sm:ml-0">
                                                <Trash className="h-4 w-4" />
                                            </button>
                                        )}
                                    </div>
                                </li>
                            )
                        })}
                    </ul>
                )}
            </section>

            {team && team.invitations.length > 0 && (
                <section className="overflow-hidden rounded-xl border border-border bg-surface shadow-sm">
                    <h2 className="border-b border-border px-6 py-3 text-sm font-semibold text-foreground">{t("pending")}</h2>
                    <ul className="divide-y divide-border">
                        {team.invitations.map(inv => (
                            <li key={inv.id} className="flex items-center gap-4 px-6 py-3">
                                <Mail className="h-4 w-4 shrink-0 text-foreground-muted" aria-hidden="true" />
                                <div className="min-w-0 flex-1">
                                    <p className="truncate text-sm text-foreground">{inv.email}</p>
                                    <p className="text-xs text-foreground-muted">
                                        {t(`roles.${inv.role}`)} · {t("expires", { date: formatDate(inv.expires_at) })}
                                    </p>
                                </div>
                                <button onClick={() => revoke(inv)} aria-label={t("revokeLabel", { email: inv.email })}
                                    className="rounded-md px-3 py-1.5 text-sm text-red-500 transition-colors hover:bg-red-500/10 cursor-pointer">
                                    {t("revoke")}
                                </button>
                            </li>
                        ))}
                    </ul>
                </section>
            )}

            {inviteOpen && (
                <InviteModal
                    companyName={companyName}
                    onClose={() => setInviteOpen(false)}
                    onCreated={invitation => setTeam(prev => prev && {
                        ...prev,
                        invitations: [invitation, ...prev.invitations.filter(i => i.email !== invitation.email)],
                    })}
                />
            )}

            {scheduleOf && <StaffScheduleModal member={scheduleOf} onClose={() => setScheduleOf(null)} />}

            {commissionOf && (
                <CommissionModal
                    member={commissionOf}
                    onClose={() => setCommissionOf(null)}
                    onSaved={percent => setTeam(prev => prev && {
                        ...prev,
                        members: prev.members.map(m => (m.id === commissionOf.id ? { ...m, commission_percent: percent } : m)),
                    })}
                />
            )}

            {toRemove && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
                    <div role="alertdialog" aria-modal="true" className="w-full max-w-md rounded-2xl border border-border bg-surface p-6 shadow-2xl">
                        <h3 className="text-lg font-semibold text-foreground">{t("confirmRemove.title", { name: toRemove.name })}</h3>
                        <p className="mt-2 text-sm text-foreground-muted">{t("confirmRemove.body")}</p>
                        <div className="mt-6 flex justify-end gap-3">
                            <button onClick={() => setToRemove(null)} className={secondaryButtonClass}>{tCommon("cancel")}</button>
                            <button onClick={() => removeMember(toRemove)}
                                className="rounded-lg bg-red-500 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-red-600 active:scale-95 cursor-pointer">
                                {t("confirmRemove.confirm")}
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </main>
    )
}

// first day of the current month on the user's clock, YYYY-MM-DD
function monthStart() {
    const d = new Date()
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`
}

function CommissionModal({ member, onClose, onSaved }: {
    member: Member
    onClose: () => void
    onSaved: (percent: number) => void
}) {
    const t = useTranslations("team")
    const tCommon = useTranslations("common")
    const locale = useLocale()
    const apiError = useApiError()

    const [percent, setPercent] = useState(String(member.commission_percent).replace(".", locale.startsWith("pt") ? "," : "."))
    const [applyThisMonth, setApplyThisMonth] = useState(true)
    const [isSaving, setIsSaving] = useState(false)

    async function handleSubmit(e: React.FormEvent) {
        e.preventDefault()
        const value = Number(percent.trim().replace(",", "."))
        if (percent.trim() === "" || Number.isNaN(value) || value < 0 || value > 100) {
            toast.error(t("commission.invalid"))
            return
        }
        setIsSaving(true)
        try {
            const res = await apiFetch(`/api/v1/team/members/${member.id}/commission`, {
                method: "PUT",
                body: JSON.stringify({ percent: value, apply_from: applyThisMonth ? monthStart() : "" }),
            })
            const data = await res.json().catch(() => null)
            if (!res.ok) {
                toast.error(apiError(data, tCommon("unexpectedError")))
                return
            }
            const saved: number = data.commission_percent
            onSaved(saved)
            const formatted = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(saved)
            const recalculated = data.recalculated > 0 ? ` ${t("commission.recalculated", { count: data.recalculated })}` : ""
            toast.success(t("commission.saved", { name: member.name, percent: formatted }) + recalculated)
            onClose()
        } catch {
            toast.error(tCommon("unexpectedError"))
        } finally {
            setIsSaving(false)
        }
    }

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
            <form onSubmit={handleSubmit} role="dialog" aria-modal="true"
                className="w-full max-w-md space-y-4 rounded-2xl border border-border bg-surface p-6 shadow-2xl">
                <div className="flex items-start justify-between gap-4">
                    <div>
                        <h3 className="text-lg font-semibold text-foreground">{t("commission.title", { name: member.name })}</h3>
                        <p className="mt-1 text-sm text-foreground-muted">{t("commission.body")}</p>
                    </div>
                    <button type="button" onClick={onClose} aria-label={tCommon("close")}
                        className="rounded-md p-1 text-foreground-muted hover:text-foreground cursor-pointer">
                        <X className="h-5 w-5" />
                    </button>
                </div>
                <Field label={t("commission.percent")} htmlFor="commission-percent">
                    <input id="commission-percent" inputMode="decimal" autoFocus required className={inputClass}
                        value={percent} onChange={e => setPercent(e.target.value)} />
                </Field>
                <label className="flex items-start gap-2 text-sm text-foreground">
                    <input type="checkbox" className="mt-0.5" checked={applyThisMonth} onChange={e => setApplyThisMonth(e.target.checked)} />
                    <span>
                        {t("commission.applyThisMonth")}
                        <span className="block text-xs text-foreground-muted">{t("commission.applyHint")}</span>
                    </span>
                </label>
                <div className="flex justify-end gap-3">
                    <button type="button" onClick={onClose} className={secondaryButtonClass}>{tCommon("cancel")}</button>
                    <button type="submit" disabled={isSaving} className={primaryButtonClass}>
                        {isSaving ? tCommon("saving") : tCommon("save")}
                    </button>
                </div>
            </form>
        </div>
    )
}

function InviteModal({ companyName, onClose, onCreated }: {
    companyName: string
    onClose: () => void
    onCreated: (invitation: Invitation) => void
}) {
    const t = useTranslations("team")
    const tCommon = useTranslations("common")
    const apiError = useApiError()

    const [email, setEmail] = useState("")
    const [role, setRole] = useState<Exclude<Role, "OWNER">>("STAFF")
    const [isSaving, setIsSaving] = useState(false)
    const [created, setCreated] = useState<{ email: string; link: string } | null>(null)

    async function handleSubmit(e: React.FormEvent) {
        e.preventDefault()
        setIsSaving(true)
        try {
            const res = await apiFetch("/api/v1/team/invitations", { method: "POST", body: JSON.stringify({ email, role }) })
            const data = await res.json()
            if (!res.ok) {
                toast.error(apiError(data, tCommon("unexpectedError")))
                return
            }
            onCreated(data.invitation)
            // the token is shown only now; the API keeps just its hash
            setCreated({ email: data.invitation.email, link: `${window.location.origin}/invite/${data.token}` })
        } catch {
            toast.error(tCommon("unexpectedError"))
        } finally {
            setIsSaving(false)
        }
    }

    async function copy(link: string) {
        try {
            await navigator.clipboard.writeText(link)
            toast.success(t("created.copied"))
        } catch {
            toast.error(tCommon("unexpectedError"))
        }
    }

    return (
        <section className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm">
            <div role="dialog" aria-modal="true" className="w-full max-w-md rounded-2xl border border-border bg-surface shadow-2xl">
                <div className="flex items-center justify-between border-b border-border p-6">
                    <h2 className="text-xl font-semibold text-foreground">{created ? t("created.title") : t("modal.title")}</h2>
                    <button onClick={onClose} aria-label={tCommon("close")} className="text-foreground-muted transition-colors hover:text-foreground cursor-pointer">
                        <X className="h-5 w-5" />
                    </button>
                </div>

                {created ? (
                    <div className="space-y-4 p-6">
                        <p className="text-sm text-foreground-muted">{t("created.body", { email: created.email })}</p>
                        <input readOnly value={created.link} aria-label={t("created.copy")} className={`${inputClass} font-mono text-xs`}
                            onFocus={e => e.currentTarget.select()} />
                        <div className="flex flex-col gap-2 sm:flex-row">
                            <button onClick={() => copy(created.link)} className={`${secondaryButtonClass} flex-1`}>
                                <Copy className="h-4 w-4" /> {t("created.copy")}
                            </button>
                            <a
                                href={`https://wa.me/?text=${encodeURIComponent(t("created.whatsappMessage", { company: companyName || "Bizly", link: created.link }))}`}
                                target="_blank" rel="noopener noreferrer"
                                className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-emerald-700"
                            >
                                <MessageCircle className="h-4 w-4" /> {t("created.whatsapp")}
                            </a>
                        </div>
                        <div className="flex justify-end pt-2">
                            <button onClick={onClose} className={primaryButtonClass}>{t("created.done")}</button>
                        </div>
                    </div>
                ) : (
                    <form onSubmit={handleSubmit} className="space-y-4 p-6">
                        <Field label={t("modal.email")} htmlFor="invite-email">
                            <input id="invite-email" type="email" required autoFocus className={inputClass} placeholder={t("modal.emailPlaceholder")}
                                value={email} onChange={e => setEmail(e.target.value)} />
                        </Field>
                        <Field label={t("modal.role")} htmlFor="invite-role" hint={t(`roleHelp.${role}`)}>
                            <select id="invite-role" className={inputClass} value={role} onChange={e => setRole(e.target.value as Exclude<Role, "OWNER">)}>
                                {ASSIGNABLE.map(r => <option key={r} value={r}>{t(`roles.${r}`)}</option>)}
                            </select>
                        </Field>
                        <div className="flex justify-end gap-3 pt-2">
                            <button type="button" onClick={onClose} className={secondaryButtonClass}>{tCommon("cancel")}</button>
                            <button type="submit" disabled={isSaving} className={primaryButtonClass}>
                                {isSaving ? t("modal.creating") : t("modal.submit")}
                            </button>
                        </div>
                    </form>
                )}
            </div>
        </section>
    )
}
