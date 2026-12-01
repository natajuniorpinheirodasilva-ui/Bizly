'use client'

import { useEffect, useState } from "react"
import { toast } from "sonner"
import { useLocale, useTranslations } from "next-intl"
import { ArrowDownRight, ArrowUpRight, ChevronLeft, ChevronRight, Edit, Plus, Trash, X } from "lucide-react"
import { apiFetch } from "@/lib/api"
import { useApiError } from "@/lib/apiError"
import { Field, inputClass, primaryButtonClass } from "../../settings/_components/ui"

type Kind = "INCOME" | "EXPENSE"
type Entry = { id: string; type: Kind; category: string; description: string; amount: number; date: string }
type Page = { items: Entry[]; total: number; page: number; limit: number }

// must match the API (transactions.go)
const CATEGORIES: Record<Kind, string[]> = {
    INCOME: ["SERVICES", "PRODUCTS", "SUBSCRIPTIONS", "OTHER"],
    EXPENSE: ["RENT", "SALARIES", "SUPPLIES", "MARKETING", "UTILITIES", "TAXES", "OTHER"],
}
const PAGE_SIZE = 10

type Form = { type: Kind; description: string; category: string; amount: string; date: string }

const today = () => {
    const d = new Date()
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
}

const emptyForm = (type: Kind = "INCOME"): Form => ({ type, description: "", category: CATEGORIES[type][0], amount: "", date: today() })

// Accepts "45", "45,90", "45.90", "1.234,56" and "1,234.56": the last . or , followed by 1-2 digits is the decimal part.
export function parseAmount(raw: string): number {
    const s = raw.trim().replace(/\s/g, "")
    const m = s.match(/^(.*?)[.,](\d{1,2})$/)
    const whole = (m ? m[1] : s).replace(/[.,]/g, "")
    if (!/^\d+$/.test(whole)) return NaN
    return Number(m ? `${whole}.${m[2]}` : whole)
}

const pillClass = (active: boolean) =>
    `rounded-md px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer ${active ? "bg-surface text-foreground shadow-sm" : "text-foreground-muted hover:text-foreground"}`

export default function TransactionsCard({ money, currency, onChange }: {
    money: (v: number) => string
    currency: string
    onChange: () => void
}) {
    const t = useTranslations("analytics.transactions")
    const tCommon = useTranslations("common")
    const locale = useLocale()
    const apiError = useApiError()

    const [data, setData] = useState<Page | null>(null)
    const [isLoading, setIsLoading] = useState(true)
    const [filter, setFilter] = useState<"ALL" | Kind>("ALL")
    const [page, setPage] = useState(1)
    const [reloadKey, setReloadKey] = useState(0)

    const [form, setForm] = useState<Form | null>(null) // null = closed
    const [editingId, setEditingId] = useState<string | null>(null)
    const [isSaving, setIsSaving] = useState(false)
    const [toDelete, setToDelete] = useState<Entry | null>(null)

    useEffect(() => {
        let ignore = false
        async function load() {
            try {
                const params = new URLSearchParams({ page: String(page), limit: String(PAGE_SIZE) })
                if (filter !== "ALL") params.set("type", filter)
                const res = await apiFetch(`/api/v1/transactions?${params}`)
                if (ignore) return
                if (!res.ok) {
                    toast.error(t("toasts.loadFailed"))
                    return
                }
                const json: Page = await res.json()
                if (ignore) return
                // deleting the last entry of the last page: go back one page
                if (json.items.length === 0 && page > 1) {
                    setPage(page - 1)
                    return
                }
                setData(json)
            } catch {
                if (!ignore) toast.error(tCommon("unexpectedError"))
            } finally {
                if (!ignore) setIsLoading(false)
            }
        }
        load()
        return () => { ignore = true }
    }, [filter, page, reloadKey, t, tCommon])

    const pages = Math.max(1, Math.ceil((data?.total ?? 0) / PAGE_SIZE))
    const formatDate = (iso: string) => {
        const [y, m, d] = iso.split("-").map(Number)
        return new Date(y, m - 1, d).toLocaleDateString(locale)
    }
    const categoryLabel = (type: Kind, category: string) =>
        t.has(`categories.${type.toLowerCase()}.${category}`) ? t(`categories.${type.toLowerCase()}.${category}`) : category

    function changeFilter(f: "ALL" | Kind) {
        setFilter(f)
        setPage(1)
    }

    function openCreate() {
        setEditingId(null)
        setForm(emptyForm(filter === "EXPENSE" ? "EXPENSE" : "INCOME"))
    }

    function openEdit(e: Entry) {
        setEditingId(e.id)
        setForm({ type: e.type, description: e.description, category: e.category, amount: String(e.amount).replace(".", locale.startsWith("pt") ? "," : "."), date: e.date })
    }

    function closeForm() {
        setForm(null)
        setEditingId(null)
    }

    async function handleSave(ev: React.FormEvent) {
        ev.preventDefault()
        if (!form) return
        const amount = parseAmount(form.amount)
        if (!form.description.trim()) return toast.error(t("validation.descriptionRequired"))
        if (!amount || amount <= 0) return toast.error(t("validation.invalidAmount"))

        setIsSaving(true)
        try {
            const res = await apiFetch(editingId ? `/api/v1/transactions/${editingId}` : "/api/v1/transactions", {
                method: editingId ? "PUT" : "POST",
                body: JSON.stringify({ ...form, amount }),
            })
            const body = await res.json()
            if (!res.ok) {
                toast.error(apiError(body, tCommon("unexpectedError")))
                return
            }
            toast.success(editingId ? t("toasts.updated") : t("toasts.created"))
            if (editingId) {
                closeForm()
            } else {
                // keep the form open for the next entry, newest first on page 1
                setForm(f => f && { ...emptyForm(f.type), category: f.category, date: f.date })
                setPage(1)
            }
            setReloadKey(k => k + 1)
            onChange()
        } catch {
            toast.error(tCommon("unexpectedError"))
        } finally {
            setIsSaving(false)
        }
    }

    async function handleDelete(entry: Entry) {
        setToDelete(null)
        try {
            const res = await apiFetch(`/api/v1/transactions/${entry.id}`, { method: "DELETE" })
            if (!res.ok) {
                toast.error(apiError(await res.json().catch(() => null), tCommon("unexpectedError")))
                return
            }
            toast.success(t("toasts.deleted"))
            if (editingId === entry.id) closeForm()
            setReloadKey(k => k + 1)
            onChange()
        } catch {
            toast.error(tCommon("unexpectedError"))
        }
    }

    const items = data?.items ?? []

    return (
        <section className="rounded-2xl border border-border bg-surface p-5 shadow-sm lg:col-span-2">
            <header className="mb-4 flex flex-wrap items-start justify-between gap-3">
                <div className="max-w-2xl">
                    <h2 className="text-sm font-semibold text-foreground">{t("title")}</h2>
                    <p className="mt-0.5 text-xs text-foreground-muted">{t("description")}</p>
                </div>
                <div className="flex items-center gap-2">
                    <div role="radiogroup" aria-label={t("filterLabel")} className="flex rounded-lg bg-background p-1">
                        {(["ALL", "INCOME", "EXPENSE"] as const).map(f => (
                            <button key={f} role="radio" aria-checked={filter === f} onClick={() => changeFilter(f)} className={pillClass(filter === f)}>
                                {t(`filter.${f === "ALL" ? "all" : f === "INCOME" ? "income" : "expense"}`)}
                            </button>
                        ))}
                    </div>
                    <button
                        onClick={() => (form ? closeForm() : openCreate())}
                        className="flex shrink-0 items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-primary-hover active:scale-95 cursor-pointer"
                    >
                        {form ? <X className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
                        {form ? tCommon("close") : t("add")}
                    </button>
                </div>
            </header>

            {form && (
                <form onSubmit={handleSave} className="mb-4 space-y-3 rounded-xl border border-border bg-background/50 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                        <h3 className="text-sm font-semibold text-foreground">{editingId ? t("editTitle") : t("newTitle")}</h3>
                        <div role="radiogroup" aria-label={t("fields.type")} className="inline-flex rounded-lg border border-border bg-surface p-1">
                            {(["INCOME", "EXPENSE"] as const).map(k => (
                                <button key={k} type="button" role="radio" aria-checked={form.type === k}
                                    onClick={() => setForm({ ...form, type: k, category: CATEGORIES[k][0] })}
                                    className={`flex items-center gap-1.5 rounded-md px-3 py-1 text-xs font-medium transition-colors cursor-pointer ${form.type === k ? "bg-primary text-white" : "text-foreground-muted hover:text-foreground"}`}>
                                    {k === "INCOME" ? <ArrowUpRight className="h-3.5 w-3.5" /> : <ArrowDownRight className="h-3.5 w-3.5" />}
                                    {t(`type.${k === "INCOME" ? "income" : "expense"}`)}
                                </button>
                            ))}
                        </div>
                    </div>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-[2fr_1.2fr_1fr_1fr]">
                        <Field label={t("fields.description")} htmlFor="tx-description">
                            <input id="tx-description" required maxLength={200} className={inputClass}
                                placeholder={form.type === "INCOME" ? t("fields.descriptionIncome") : t("fields.descriptionExpense")}
                                value={form.description} onChange={e => setForm({ ...form, description: e.target.value })} />
                        </Field>
                        <Field label={t("fields.category")} htmlFor="tx-category">
                            <select id="tx-category" className={inputClass}
                                value={form.category} onChange={e => setForm({ ...form, category: e.target.value })}>
                                {CATEGORIES[form.type].map(c => <option key={c} value={c}>{categoryLabel(form.type, c)}</option>)}
                            </select>
                        </Field>
                        <Field label={t("fields.amount", { currency })} htmlFor="tx-amount">
                            <input id="tx-amount" inputMode="decimal" placeholder="0,00" required className={inputClass}
                                value={form.amount} onChange={e => setForm({ ...form, amount: e.target.value })} />
                        </Field>
                        <Field label={t("fields.date")} htmlFor="tx-date">
                            <input id="tx-date" type="date" required className={inputClass}
                                value={form.date} onChange={e => setForm({ ...form, date: e.target.value })} />
                        </Field>
                    </div>
                    <div className="flex justify-end gap-2">
                        {editingId && (
                            <button type="button" onClick={closeForm}
                                className="rounded-lg border border-border px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-background cursor-pointer">
                                {tCommon("cancel")}
                            </button>
                        )}
                        <button type="submit" disabled={isSaving} className={primaryButtonClass}>
                            {isSaving ? tCommon("saving") : tCommon("save")}
                        </button>
                    </div>
                </form>
            )}

            {isLoading ? (
                <div className="space-y-2">
                    {Array.from({ length: 3 }).map((_, i) => <div key={i} className="h-10 animate-pulse rounded-lg bg-border" />)}
                </div>
            ) : items.length === 0 ? (
                <p className="rounded-xl border border-dashed border-border bg-background/50 py-8 text-center text-sm text-foreground-muted">
                    {t("empty")}
                </p>
            ) : (
                <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm">
                        <thead>
                            <tr className="border-b border-border text-xs">
                                <th className="py-2 pr-2 font-medium text-foreground-muted">{t("columns.date")}</th>
                                <th className="py-2 pr-2 font-medium text-foreground-muted">{t("columns.description")}</th>
                                <th className="py-2 pr-2 font-medium text-foreground-muted">{t("columns.category")}</th>
                                <th className="py-2 pr-2 text-right font-medium text-foreground-muted">{t("columns.amount")}</th>
                                <th className="w-20" />
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-border">
                            {items.map(x => {
                                const isIncome = x.type === "INCOME"
                                const Icon = isIncome ? ArrowUpRight : ArrowDownRight
                                return (
                                    <tr key={x.id} className={`hover:bg-background/50 ${editingId === x.id ? "bg-primary/5" : ""}`}>
                                        <td className="py-2 pr-2 whitespace-nowrap tabular-nums text-foreground-muted">{formatDate(x.date)}</td>
                                        <td className="py-2 pr-2 text-foreground">{x.description}</td>
                                        <td className="py-2 pr-2 text-foreground-muted">
                                            {t(`type.${isIncome ? "income" : "expense"}`)} · {categoryLabel(x.type, x.category)}
                                        </td>
                                        <td className="py-2 pr-2 text-right font-medium whitespace-nowrap tabular-nums text-foreground">
                                            <span className="inline-flex items-center gap-1">
                                                <Icon aria-hidden className="h-3.5 w-3.5"
                                                    style={{ color: isIncome ? "var(--success-text)" : "var(--chart-negative)" }} />
                                                {isIncome ? "+" : "−"}{money(x.amount)}
                                            </span>
                                        </td>
                                        <td className="py-2 text-right whitespace-nowrap">
                                            <button onClick={() => openEdit(x)} aria-label={t("editLabel", { description: x.description })}
                                                className="rounded-md p-1.5 text-foreground-muted transition-colors hover:bg-background hover:text-foreground cursor-pointer">
                                                <Edit className="h-3.5 w-3.5" />
                                            </button>
                                            <button onClick={() => setToDelete(x)} aria-label={t("deleteLabel", { description: x.description })}
                                                className="rounded-md p-1.5 text-red-500 transition-colors hover:bg-red-500/10 cursor-pointer">
                                                <Trash className="h-3.5 w-3.5" />
                                            </button>
                                        </td>
                                    </tr>
                                )
                            })}
                        </tbody>
                    </table>
                </div>
            )}

            {data && data.total > PAGE_SIZE && (
                <div className="mt-3 flex items-center justify-between text-xs text-foreground-muted">
                    <span>{t("pagination.page", { page, pages })}</span>
                    <div className="flex gap-2">
                        <button onClick={() => setPage(page - 1)} disabled={page <= 1} aria-label={t("pagination.previous")}
                            className="rounded-lg border border-border p-1.5 cursor-pointer disabled:cursor-not-allowed disabled:opacity-40">
                            <ChevronLeft className="h-4 w-4" />
                        </button>
                        <button onClick={() => setPage(page + 1)} disabled={page >= pages} aria-label={t("pagination.next")}
                            className="rounded-lg border border-border p-1.5 cursor-pointer disabled:cursor-not-allowed disabled:opacity-40">
                            <ChevronRight className="h-4 w-4" />
                        </button>
                    </div>
                </div>
            )}

            {toDelete && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
                    <div className="w-full max-w-md rounded-2xl border border-border bg-surface p-6 shadow-2xl">
                        <h3 className="text-lg font-semibold text-foreground">{t("confirmDelete.title", { description: toDelete.description })}</h3>
                        <p className="mt-2 text-sm text-foreground-muted">{t("confirmDelete.body")}</p>
                        <div className="mt-6 flex justify-end gap-3">
                            <button onClick={() => setToDelete(null)}
                                className="rounded-lg border border-border px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-background cursor-pointer">
                                {tCommon("cancel")}
                            </button>
                            <button onClick={() => handleDelete(toDelete)}
                                className="rounded-lg bg-red-500 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-red-600 cursor-pointer">
                                {t("confirmDelete.confirm")}
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </section>
    )
}
