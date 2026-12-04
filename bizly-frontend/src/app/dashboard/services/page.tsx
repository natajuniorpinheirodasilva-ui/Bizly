'use client'

import { useEffect, useState } from "react"
import { toast } from "sonner"
import { useLocale, useTranslations } from "next-intl"
import { Plus, Edit, Trash, X, Clock, RotateCcw } from "lucide-react"
import { apiFetch } from "@/lib/api"
import { SheetHandle, useSheetDrag } from "@/components/ui/useSheetDrag"
import { useApiError } from "@/lib/apiError"
import { Field, inputClass, primaryButtonClass, secondaryButtonClass } from "../settings/_components/ui"

type Service = {
    id: string
    name: string
    description: string | null
    duration: number
    price: number
    is_active: boolean
}

type ServiceForm = { name: string; description: string; duration: number; price: string }

const EMPTY_FORM: ServiceForm = { name: "", description: "", duration: 60, price: "0" }

// active first, then by name
function sortServices(list: Service[]) {
    return [...list].sort((a, b) => Number(b.is_active) - Number(a.is_active) || a.name.localeCompare(b.name))
}

export default function ServicesPage() {
    const t = useTranslations("services")
    const tCommon = useTranslations("common")
    const locale = useLocale()
    const apiError = useApiError()

    const [services, setServices] = useState<Service[]>([])
    const [currency, setCurrency] = useState("BRL")
    const [isLoading, setIsLoading] = useState(true)

    const [modalOpen, setModalOpen] = useState(false)
    const [editingId, setEditingId] = useState<string | null>(null)
    const { sheetRef, dragProps } = useSheetDrag(() => setModalOpen(false))
    const [form, setForm] = useState<ServiceForm>(EMPTY_FORM)
    const [isSaving, setIsSaving] = useState(false)

    const [toDelete, setToDelete] = useState<Service | null>(null)

    useEffect(() => {
        async function load() {
            try {
                const [servicesRes, companyRes] = await Promise.all([
                    apiFetch("/api/v1/services?include_inactive=true"),
                    apiFetch("/api/v1/settings/company"),
                ])
                if (!servicesRes.ok) {
                    toast.error(t("toasts.loadFailed"))
                    return
                }
                setServices(sortServices(await servicesRes.json()))
                if (companyRes.ok) setCurrency((await companyRes.json()).currency)
            } catch {
                toast.error(tCommon("unexpectedError"))
            } finally {
                setIsLoading(false)
            }
        }
        load()
    }, [t, tCommon])

    const formatPrice = (value: number) =>
        new Intl.NumberFormat(locale, { style: "currency", currency }).format(value)

    function openCreate() {
        setEditingId(null)
        setForm(EMPTY_FORM)
        setModalOpen(true)
    }

    function openEdit(s: Service) {
        setEditingId(s.id)
        setForm({ name: s.name, description: s.description ?? "", duration: s.duration, price: String(s.price) })
        setModalOpen(true)
    }

    function replaceService(updated: Service) {
        setServices(prev => sortServices(prev.map(s => (s.id === updated.id ? updated : s))))
    }

    async function handleSave(e: React.FormEvent) {
        e.preventDefault()
        const price = Number(form.price.replace(",", "."))
        if (!form.name.trim()) return toast.error(t("validation.nameRequired"))
        if (Number.isNaN(price) || price < 0) return toast.error(t("validation.invalidPrice"))

        setIsSaving(true)
        try {
            const res = await apiFetch(editingId ? `/api/v1/services/${editingId}` : "/api/v1/services", {
                method: editingId ? "PUT" : "POST",
                body: JSON.stringify({ ...form, price }),
            })
            const data = await res.json()
            if (!res.ok) {
                toast.error(apiError(data, tCommon("unexpectedError")))
                return
            }
            if (editingId) {
                replaceService(data)
            } else {
                setServices(prev => sortServices([...prev, data]))
            }
            setModalOpen(false)
            toast.success(editingId ? t("toasts.updated") : t("toasts.created"))
        } catch {
            toast.error(tCommon("unexpectedError"))
        } finally {
            setIsSaving(false)
        }
    }

    async function handleDelete(service: Service) {
        setToDelete(null)
        try {
            const res = await apiFetch(`/api/v1/services/${service.id}`, { method: "DELETE" })
            if (res.status === 204) {
                setServices(prev => prev.filter(s => s.id !== service.id))
                toast.success(t("toasts.deleted"))
                return
            }
            const data = await res.json().catch(() => null)
            if (!res.ok) {
                toast.error(apiError(data, tCommon("unexpectedError")))
                return
            }
            // 200: the service had appointments and was deactivated instead
            replaceService(data)
            toast.info(t("toasts.deactivated"))
        } catch {
            toast.error(tCommon("unexpectedError"))
        }
    }

    async function handleReactivate(s: Service) {
        try {
            const res = await apiFetch(`/api/v1/services/${s.id}`, {
                method: "PUT",
                body: JSON.stringify({
                    name: s.name, description: s.description ?? "", duration: s.duration, price: s.price, is_active: true,
                }),
            })
            const data = await res.json()
            if (!res.ok) {
                toast.error(apiError(data, tCommon("unexpectedError")))
                return
            }
            replaceService(data)
            toast.success(t("toasts.reactivated"))
        } catch {
            toast.error(tCommon("unexpectedError"))
        }
    }

    return (
        <main className="space-y-6">
            <header className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                    <h1 className="text-2xl font-bold tracking-tight text-foreground">{t("title")}</h1>
                    <p className="mt-1 text-sm text-foreground-muted">{t("description")}</p>
                </div>
                <button onClick={openCreate} className={`${primaryButtonClass} flex items-center justify-center gap-2`}>
                    <Plus className="h-4 w-4" />
                    {t("add")}
                </button>
            </header>

            <section className="overflow-hidden rounded-xl border border-border bg-surface shadow-sm">
                {isLoading ? (
                    <div className="space-y-3 p-4">
                        {Array.from({ length: 3 }).map((_, i) => (
                            <div key={i} className="h-12 animate-pulse rounded-lg bg-border" />
                        ))}
                    </div>
                ) : services.length === 0 ? (
                    <p className="px-6 py-12 text-center text-sm text-foreground-muted">
                        {t("empty")}
                    </p>
                ) : (
                    <ul className="divide-y divide-border">
                        {services.map(s => (
                            // phones: name on its own (up to 2 lines), duration and price below it; desktop: one row
                            <li key={s.id} className={`flex items-start gap-3 px-4 py-4 sm:items-center sm:gap-4 sm:px-6 ${s.is_active ? "" : "bg-background/50"}`}>
                                <div className="min-w-0 flex-1">
                                    <p className={`flex flex-wrap items-center gap-x-2 gap-y-1 font-medium sm:flex-nowrap ${s.is_active ? "text-foreground" : "text-foreground-muted"}`}>
                                        <span className="line-clamp-2 wrap-break-word sm:truncate">{s.name}</span>
                                        {!s.is_active && (
                                            <span title={t("inactiveHint")} className="shrink-0 rounded-full border border-border px-2 py-0.5 text-xs font-medium text-foreground-muted">
                                                {t("inactive")}
                                            </span>
                                        )}
                                    </p>
                                    {s.description && (
                                        <p className="line-clamp-2 text-xs text-foreground-muted sm:truncate">{s.description}</p>
                                    )}
                                    <p className="mt-1.5 flex items-center gap-3 text-sm text-foreground-muted sm:hidden">
                                        <span className="flex items-center gap-1"><Clock className="h-3.5 w-3.5" aria-hidden="true" />{t("minutes", { minutes: s.duration })}</span>
                                        <span className="font-medium text-foreground">{formatPrice(s.price)}</span>
                                    </p>
                                </div>
                                <span className="hidden shrink-0 items-center gap-1 text-sm text-foreground-muted sm:flex">
                                    <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                                    {t("minutes", { minutes: s.duration })}
                                </span>
                                <span className="hidden w-24 shrink-0 text-right text-sm font-medium text-foreground sm:block">
                                    {formatPrice(s.price)}
                                </span>
                                <div className="flex shrink-0 gap-1">
                                    {s.is_active ? (
                                        <>
                                            <button onClick={() => openEdit(s)} aria-label={t("editLabel", { name: s.name })}
                                                className="rounded-md p-2 text-foreground-muted transition-colors hover:bg-border hover:text-foreground cursor-pointer">
                                                <Edit className="h-4 w-4" />
                                            </button>
                                            <button onClick={() => setToDelete(s)} aria-label={t("deleteLabel", { name: s.name })}
                                                className="rounded-md p-2 text-red-500 transition-colors hover:bg-red-500/10 cursor-pointer">
                                                <Trash className="h-4 w-4" />
                                            </button>
                                        </>
                                    ) : (
                                        <button onClick={() => handleReactivate(s)} aria-label={t("reactivateLabel", { name: s.name })}
                                            className="flex items-center gap-1.5 rounded-md px-2 py-1.5 text-sm text-primary transition-colors hover:bg-primary/10 cursor-pointer">
                                            <RotateCcw className="h-4 w-4" />
                                            {t("reactivate")}
                                        </button>
                                    )}
                                </div>
                            </li>
                        ))}
                    </ul>
                )}
            </section>

            {modalOpen && (
                <section className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 backdrop-blur-sm sm:items-center sm:p-4">
                    <div ref={sheetRef} className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-t-2xl border border-border bg-surface shadow-2xl sm:rounded-2xl">
                        <SheetHandle {...dragProps} />
                        <div {...dragProps} className="flex items-center justify-between border-b border-border px-6 pt-2 pb-5 sm:p-6">
                            <h2 className="text-xl font-semibold text-foreground">
                                {editingId ? t("editTitle") : t("newTitle")}
                            </h2>
                            <button onClick={() => setModalOpen(false)} aria-label={tCommon("close")}
                                className="hidden text-foreground-muted transition-colors hover:text-foreground cursor-pointer sm:block">
                                <X className="h-5 w-5" />
                            </button>
                        </div>
                        <form onSubmit={handleSave} className="space-y-4 p-6">
                            <Field label={t("fields.name")} htmlFor="svc-name">
                                <input id="svc-name" required maxLength={120} className={inputClass} placeholder={t("fields.namePlaceholder")}
                                    value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} />
                            </Field>
                            <Field label={t("fields.description")} htmlFor="svc-desc">
                                <textarea id="svc-desc" rows={2} maxLength={500} className={inputClass} placeholder={t("fields.descriptionPlaceholder")}
                                    value={form.description} onChange={e => setForm({ ...form, description: e.target.value })} />
                            </Field>
                            <div className="grid grid-cols-2 gap-4">
                                <Field label={t("fields.duration")} htmlFor="svc-duration">
                                    <input id="svc-duration" type="number" min={5} max={480} step={5} required className={inputClass}
                                        value={form.duration} onChange={e => setForm({ ...form, duration: Number(e.target.value) })} />
                                </Field>
                                <Field label={t("fields.price", { currency })} htmlFor="svc-price">
                                    <input id="svc-price" inputMode="decimal" required className={inputClass}
                                        value={form.price} onChange={e => setForm({ ...form, price: e.target.value })} />
                                </Field>
                            </div>
                            <div className="flex justify-end gap-3 pt-4">
                                <button type="button" onClick={() => setModalOpen(false)} className={secondaryButtonClass}>
                                    {tCommon("cancel")}
                                </button>
                                <button type="submit" disabled={isSaving} className={primaryButtonClass}>
                                    {isSaving ? tCommon("saving") : tCommon("save")}
                                </button>
                            </div>
                        </form>
                    </div>
                </section>
            )}

            {toDelete && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
                    <div className="w-full max-w-md rounded-2xl border border-border bg-surface p-6 shadow-2xl">
                        <h3 className="text-lg font-semibold text-foreground">{t("confirmDelete.title", { name: toDelete.name })}</h3>
                        <p className="mt-2 text-sm text-foreground-muted">{t("confirmDelete.body")}</p>
                        <div className="mt-6 flex justify-end gap-3">
                            <button onClick={() => setToDelete(null)} className={secondaryButtonClass}>
                                {tCommon("cancel")}
                            </button>
                            <button onClick={() => handleDelete(toDelete)}
                                className="rounded-lg bg-red-500 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-red-600 active:scale-95 cursor-pointer">
                                {t("confirmDelete.confirm")}
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </main>
    )
}
