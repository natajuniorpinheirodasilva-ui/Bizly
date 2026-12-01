'use client'

import { useEffect, useState } from "react"
import { Search, Plus, MoreHorizontal, Check, Trash, Edit, X, Download, ChevronLeft, ChevronRight } from "lucide-react"
import { apiFetch } from "@/lib/api"
import { useApiError } from "@/lib/apiError"
import ExportDialog from "@/components/ExportDialog"
import { useSession } from "@/components/Session"
import { useLocale, useTranslations } from "next-intl"
import { toast } from "sonner"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"

type Client = {
    id: string
    name: string
    email: string | null
    phone: string | null
    status: string
    created_at: string
}

const PAGE_SIZE = 20

export default function ClientsPage() {
    const t = useTranslations("clients")
    const tCommon = useTranslations("common")
    const locale = useLocale()
    const apiError = useApiError()
    const { isManager } = useSession()

    const [clients, setClients] = useState<Client[]>([])
    const [page, setPage] = useState<number>(1)
    const [total, setTotal] = useState<number>(0)
    const [reloadKey, setReloadKey] = useState<number>(0)

    const [isLoading, setIsLoading] = useState<boolean>(true)

    const [searchQuery, setSearchQuery] = useState<string>("")
    const [debouncedQuery, setDebouncedQuery] = useState<string>("")

    const [isModalOpen, setIsModalOpen] = useState<boolean>(false)
    const [exportOpen, setExportOpen] = useState(false)
    const [isSubmitting, setIsSubmitting] = useState<boolean>(false)
    const [formData, setFormData] = useState({
        name: "",
        email: "",
        phone: ""
    })

    const [editingClientId, setEditingClientId] = useState<string | null>(null)
    const [editFormData, setEditFormData] = useState({ name: "", email: "", phone: "", status: "" })

    const [deleteDialogOpen, setDeleteDialogOpen] = useState<boolean>(false)
    const [clientToDelete, setClientToDelete] = useState<string | null>(null)

    // wait for the user to stop typing before searching
    useEffect(() => {
        const t = setTimeout(() => {
            setDebouncedQuery(searchQuery.trim())
            setPage(1)
        }, 300)
        return () => clearTimeout(t)
    }, [searchQuery])

    useEffect(() => {
        async function fetchClients() {
            try {
                const params = new URLSearchParams({ page: String(page), limit: String(PAGE_SIZE), q: debouncedQuery })
                const res = await apiFetch(`/api/v1/clients?${params}`)
                if (!res.ok) {
                    toast.error(t("toasts.fetchFailed"))
                    return
                }
                const data = await res.json()
                if (data.items.length === 0 && page > 1) {
                    setPage(page - 1)
                    return
                }

                setClients(data.items)
                setTotal(data.total)
            } catch {
                toast.error(t("toasts.fetchFailed"))
            } finally {
                setIsLoading(false)
            }
        }
        fetchClients()
    }, [page, debouncedQuery, reloadKey, t])

    const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE))

    async function handleAddClient(e: React.FormEvent) {
        e.preventDefault()
        if (formData.name.trim() === "" && formData.email.trim() === "" && formData.phone.trim() === "") {
            toast.error(t("validation.fillFields"))
            return
        }

        if (formData.name.trim() === "") {
            toast.error(t("validation.nameRequired"))
            return
        }

        if (formData.phone.trim() === "" && formData.email.trim() === "") {
            toast.error(t("validation.contactRequired"))
            return
        }

        setIsSubmitting(true)

        try {
            const res = await apiFetch("/api/v1/clients", {
                method: "POST",
                body: JSON.stringify(formData)
            })

            const data = await res.json()

            if (!res.ok) {
                toast.error(apiError(data, tCommon("unexpectedError")))
                return
            }

            setReloadKey(k => k + 1); setPage(1)
            setFormData({ name: "", email: "", phone: "" })
            setIsModalOpen(false)
            toast.success(t("toasts.created"))
        } catch {
            toast.error(tCommon("unexpectedError"))
        } finally {
            setIsSubmitting(false)
        }
    }

    function startEditing(client: Client) {
        setEditingClientId(client.id)
        setEditFormData({
            name: client.name,
            email: client.email ?? "",
            phone: client.phone ?? "",
            status: client.status
        })
    }

    async function saveEdit(id: string, client: Client) {
        const hasChanged =
            editFormData.name !== client.name ||
            editFormData.email !== (client.email ?? "") ||
            editFormData.phone !== (client.phone ?? "") ||
            editFormData.status !== client.status

        if (!hasChanged) {
            setEditingClientId(null)
            return
        }

        if (editFormData.phone.trim() === "" && editFormData.email.trim() === "") {
            toast.error(t("validation.keepContact"))
            return
        }

        try {
            const response = await apiFetch(`/api/v1/clients/${id}`, {
                method: "PUT",
                body: JSON.stringify(editFormData)
            })

            const data = await response.json()

            if (!response.ok) {
                toast.error(apiError(data, tCommon("unexpectedError")))
                return
            }

            setClients(clients.map(c => (c.id === id ? data : c)))
            setEditingClientId(null)
            toast.success(t("toasts.updated"))
        } catch {
            toast.error(tCommon("unexpectedError"))
        }

    }

    function waitingConfirmation(id: string) {
        setClientToDelete(id)
        setDeleteDialogOpen(true)
    }

    async function handleDeleteClient(id: string) {
        if (!clientToDelete) return

        try {
            const response = await apiFetch(`/api/v1/clients/${id}`, {
                method: "DELETE"
            })

            if (!response.ok) {
                const data = await response.json().catch(() => null)
                toast.error(apiError(data, tCommon("unexpectedError")))
                return
            }

            setReloadKey(k => k + 1)
            toast.success(t("toasts.deleted"))
        } catch {
            toast.error(tCommon("unexpectedError"))
        }
    }

    function handleGeneratePDF() {
        setExportOpen(true)
    }

    // this month, for the "registered between" option
    const now = new Date()
    const monthRange = {
        start: `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-01`,
        end: new Date(now.getFullYear(), now.getMonth() + 1, 0).toLocaleDateString("en-CA"),
    }

    return (
        <main className="space-y-6">
            {/* page header */}
            <header className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                    <h1 className="text-2xl font-bold tracking-tight text-foreground">
                        {t("title")}
                    </h1>
                    <p className="mt-1 text-sm text-foreground-muted">
                        {t("subtitle")}
                    </p>
                </div>

                <div className="flex items-center gap-3">
                    {/* exporting the whole client base is for owner/admins (the API enforces it) */}
                    {isManager && (
                        <button
                            onClick={handleGeneratePDF}
                            className="flex items-center justify-center gap-2 rounded-lg border border-border bg-surface px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-background active:scale-95 cursor-pointer"
                        >
                            <Download className="h-4 w-4" />
                            {t("exportPdf")}
                        </button>
                    )}

                    <button
                        onClick={() => setIsModalOpen(true)}
                        className="flex items-center justify-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-primary-hover active:scale-95 cursor-pointer"
                    >
                        <Plus className="h-4 w-4" />
                        {t("addClient")}
                    </button>
                </div>
            </header>

            {/* toolbar & search */}
            <div className="flex items-center justify-between rounded-xl border border-border bg-surface p-2 shadow-sm">
                <div className="relative w-full max-w-sm">
                    <div className="absolute inset-y-0 left-0 flex items-center pl-3">
                        <Search className="h-4 w-4 text-foreground-muted" />
                    </div>
                    <input
                        type="text"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder={t("searchPlaceholder")}
                        aria-label={t("searchPlaceholder")}
                        className="w-full rounded-lg border border-border bg-background py-2 pl-10 pr-4 text-sm text-foreground placeholder:text-foreground-muted focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
                    />
                </div>
            </div>

            {/* clients table */}
            <section className="overflow-hidden rounded-xl border border-border bg-surface shadow-sm">
                <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm">
                        <thead className="border-b border-border bg-background/50">
                            <tr>
                                <th className="px-6 py-4 font-medium text-foreground-muted">
                                    {t("columns.name")}
                                </th>

                                <th className="px-6 py-4 font-medium text-foreground-muted">
                                    {t("columns.contact")}
                                </th>

                                <th className="px-6 py-4 font-medium text-foreground-muted">
                                    {t("columns.status")}
                                </th>

                                <th className="px-6 py-4 font-medium text-foreground-muted">
                                    {t("columns.added")}
                                </th>

                                <th className="px-6 py-4 text-right font-medium text-foreground-muted">
                                    {t("columns.actions")}
                                </th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-border">
                            {isLoading ? (
                                // loading skeleton
                                Array.from({ length: 3 }).map((_, i) => (
                                    <tr key={i} className="animate-pulse">
                                        <td className="px-6 py-4">
                                            <div className="h-4 w-32 rounded bg-border" />
                                        </td>

                                        <td className="px-6 py-4">
                                            <div className="h-4 w-40 rounded bg-border" />
                                        </td>

                                        <td className="px-6 py-4">
                                            <div className="h-6 w-16 rounded-full bg-border" />
                                        </td>

                                        <td className="px-6 py-4">
                                            <div className="h-4 w-24 rounded bg-border" />
                                        </td>

                                        <td className="px-6 py-4 text-right">
                                            <div className="ml-auto h-8 w-8 rounded bg-border" />
                                        </td>
                                    </tr>
                                ))
                            ) : clients.length === 0 ? (
                                // empty state
                                <tr>
                                    <td colSpan={5} className="px-6 py-12 text-center text-foreground-muted">
                                        {searchQuery ? t("noMatch") : t("empty")}
                                    </td>
                                </tr>
                            ) : (
                                // actual data
                                clients.map((client) => (
                                    editingClientId === client.id ? (
                                        <tr key={client.id} className="bg-background/50">
                                            <td className="px-6 py-4">
                                                <input
                                                    type="text"
                                                    placeholder={t("fields.name")}
                                                    aria-label={t("fields.name")}
                                                    value={editFormData.name}
                                                    onChange={(e) => setEditFormData({ ...editFormData, name: e.target.value })}
                                                    className="w-full rounded-md border border-border bg-background px-3 py-1.5 text-sm focus:border-primary focus:outline-none"
                                                />
                                            </td>
                                            <td className="px-6 py-4">
                                                <div className="flex flex-col gap-2">
                                                    <input
                                                        type="email"
                                                        placeholder={t("fields.email")}
                                                        aria-label={t("fields.email")}
                                                        value={editFormData.email}
                                                        onChange={(e) => setEditFormData({ ...editFormData, email: e.target.value })}
                                                        className="w-full rounded-md border border-border bg-background px-3 py-1.5 text-sm focus:border-primary focus:outline-none"
                                                    />
                                                    <input
                                                        type="tel"
                                                        placeholder={t("fields.phone")}
                                                        aria-label={t("fields.phone")}
                                                        value={editFormData.phone}
                                                        onChange={(e) => setEditFormData({ ...editFormData, phone: e.target.value })}
                                                        className="w-full rounded-md border border-border bg-background px-3 py-1.5 text-sm focus:border-primary focus:outline-none"
                                                    />
                                                </div>
                                            </td>
                                            <td className="px-6 py-4">
                                                <select
                                                    aria-label={t("columns.status")}
                                                    value={editFormData.status}
                                                    onChange={(e) => setEditFormData({ ...editFormData, status: e.target.value })}
                                                    className="w-full rounded-md border border-border bg-background px-3 py-1.5 text-sm focus:border-primary focus:outline-none"
                                                >
                                                    <option value="ACTIVE">
                                                        {t("status.ACTIVE")}
                                                    </option>

                                                    <option value="INACTIVE">
                                                        {t("status.INACTIVE")}
                                                    </option>
                                                </select>
                                            </td>
                                            <td className="px-6 py-4 text-foreground-muted">
                                                {new Date(client.created_at).toLocaleDateString(locale)}
                                            </td>
                                            <td className="px-6 py-4 text-right">
                                                <div className="flex justify-end gap-2">
                                                    <button
                                                        aria-label={t("saveEdit")}
                                                        onClick={() => saveEdit(client.id, client)}
                                                        className="rounded-md bg-emerald-500/10 p-2 text-emerald-500 transition-colors hover:bg-emerald-500/20 cursor-pointer"
                                                    >
                                                        <Check className="h-4 w-4" />
                                                    </button>
                                                    <button
                                                        aria-label={t("cancelEdit")}
                                                        onClick={() => setEditingClientId(null)}
                                                        className="rounded-md bg-red-500/10 p-2 text-red-500 transition-colors hover:bg-red-500/20 cursor-pointer"
                                                    >
                                                        <X className="h-4 w-4" />
                                                    </button>
                                                </div>
                                            </td>
                                        </tr>
                                    ) : (
                                        <tr key={client.id} className="transition-colors hover:bg-background/50">
                                            <td className="px-6 py-4 font-medium capitalize text-foreground">
                                                {client.name}
                                            </td>
                                            <td className="px-6 py-4">
                                                <div className="flex flex-col">
                                                    <span className="text-foreground">{client.email}</span>
                                                    <span className="mt-0.5 text-xs text-foreground-muted">{client.phone}</span>
                                                </div>
                                            </td>
                                            <td className="px-6 py-4">
                                                <span className={`inline-flex items-center rounded-full border px-2 py-1 text-xs font-medium ${client.status === 'ACTIVE'
                                                    ? 'border-emerald-500/20 bg-emerald-500/10 text-emerald-500'
                                                    : 'border-red-500/20 bg-red-500/10 text-red-500'
                                                    }`}>
                                                    {client.status === "ACTIVE" ? t("status.ACTIVE") : t("status.INACTIVE")}
                                                </span>
                                            </td>
                                            <td className="px-6 py-4 text-foreground-muted">
                                                {new Date(client.created_at).toLocaleDateString(locale)}
                                            </td>
                                            <td className="px-6 py-4 text-right">
                                                <DropdownMenu>
                                                    <DropdownMenuTrigger aria-label={t("rowActions", { name: client.name })} className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-foreground-muted outline-none transition-colors hover:bg-border hover:text-foreground focus:ring-2 focus:ring-primary/50">
                                                        <MoreHorizontal className="h-4 w-4" />
                                                    </DropdownMenuTrigger>

                                                    <DropdownMenuContent
                                                        align="end"
                                                        className="w-32"
                                                    >
                                                        <DropdownMenuItem
                                                            onClick={() => startEditing(client)}
                                                            className="cursor-pointer"
                                                        >
                                                            <Edit />
                                                            <span>{tCommon("edit")}</span>
                                                        </DropdownMenuItem>

                                                        <DropdownMenuItem
                                                            onClick={() => waitingConfirmation(client.id)}
                                                            className="cursor-pointer text-red-500 focus:bg-red-500/10 focus:text-red-500"
                                                        >
                                                            <Trash />
                                                            <span>{tCommon("delete")}</span>
                                                        </DropdownMenuItem>
                                                    </DropdownMenuContent>
                                                </DropdownMenu>
                                            </td>
                                        </tr>
                                    )
                                ))
                            )}
                        </tbody>
                    </table>
                    <div className="flex items-center justify-between border-t border-border px-6 py-4 text-sm">
                        <span className="text-muted-foreground">
                            {t("pagination", { page, totalPages, total })}
                        </span>
                        <div className="flex gap-2">
                            <button
                                aria-label={t("previousPage")}
                                onClick={() => setPage(page - 1)}
                                disabled={page <= 1}
                                className="rounded-lg border border-border p-2 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                            >
                                <ChevronLeft className="h-4 w-4" />
                            </button>
                            <button
                                aria-label={t("nextPage")}
                                onClick={() => setPage(page + 1)}
                                disabled={page >= totalPages}
                                className="rounded-lg border border-border p-2 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                            >
                                <ChevronRight className="h-4 w-4" />
                            </button>
                        </div>
                    </div>
                </div>
            </section>

            {/* add client modal */}
            {isModalOpen && (
                <section className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm">
                    <div className="w-full max-w-md rounded-2xl border border-border bg-surface shadow-2xl">
                        <div className="flex items-center justify-between border-b border-border p-6">
                            <h2 className="text-xl font-semibold text-foreground">{t("modal.title")}</h2>
                            <button
                                aria-label={tCommon("close")}
                                onClick={() => setIsModalOpen(false)}
                                className="text-foreground-muted transition-colors hover:text-foreground"
                            >
                                <X className="h-5 w-5" />
                            </button>
                        </div>
                        <form onSubmit={handleAddClient} className="p-6">
                            <div className="space-y-4">
                                <div>
                                    <label htmlFor="name" className="mb-2 block text-sm font-medium text-foreground">
                                        {t("fields.name")}
                                    </label>
                                    <input
                                        id="name"
                                        type="text"
                                        value={formData.name}
                                        onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                                        className="w-full rounded-lg border border-border bg-background px-4 py-2.5 text-sm text-foreground focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
                                        placeholder={t("fields.namePlaceholder")}
                                    />
                                </div>
                                <div>
                                    <label htmlFor="email" className="mb-2 block text-sm font-medium text-foreground">
                                        {t("fields.email")}
                                    </label>
                                    <input
                                        id="email"
                                        type="email"
                                        value={formData.email}
                                        onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                                        className="w-full rounded-lg border border-border bg-background px-4 py-2.5 text-sm text-foreground focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
                                        placeholder={t("fields.emailPlaceholder")}
                                    />
                                </div>
                                <div>
                                    <label htmlFor="phone" className="mb-2 block text-sm font-medium text-foreground">
                                        {t("fields.phone")}
                                    </label>
                                    <input
                                        id="phone"
                                        type="tel"
                                        value={formData.phone}
                                        onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                                        className="w-full rounded-lg border border-border bg-background px-4 py-2.5 text-sm text-foreground focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
                                        placeholder={t("fields.phonePlaceholder")}
                                    />
                                </div>
                            </div>

                            <div className="mt-8 flex justify-end gap-3">
                                <button
                                    type="button"
                                    onClick={() => setIsModalOpen(false)}
                                    className="rounded-lg px-4 py-2 text-sm font-medium text-foreground-muted transition-colors hover:bg-border hover:text-foreground cursor-pointer"
                                >
                                    {tCommon("cancel")}
                                </button>
                                <button
                                    type="submit"
                                    disabled={isSubmitting}
                                    className="rounded-lg bg-primary px-6 py-2 text-sm font-medium text-white transition-colors hover:bg-primary-hover disabled:opacity-50 cursor-pointer"
                                >
                                    {isSubmitting ? tCommon("saving") : tCommon("save")}
                                </button>
                            </div>
                        </form>
                    </div>
                </section>
            )}

            {deleteDialogOpen && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
                    <div className="w-full max-w-md rounded-2xl border border-border bg-surface p-6 shadow-2xl">
                        <h3 className="text-lg font-semibold text-foreground">
                            {t("confirmDelete.title")}
                        </h3>

                        <p className="mt-2 text-sm text-foreground-muted">
                            {t("confirmDelete.body")}
                        </p>

                        <div className="mt-6 flex justify-end gap-3">
                            <button
                                onClick={() => {
                                    if (clientToDelete) handleDeleteClient(clientToDelete)
                                    setDeleteDialogOpen(false)
                                }}
                                className="flex items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-gray-900 active:scale-95 cursor-pointer"

                            >
                                {t("confirmDelete.confirm")}
                            </button>

                            <button
                                onClick={() => setDeleteDialogOpen(false)}
                                className="flex items-center justify-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-primary-hover active:scale-95 cursor-pointer"
                            >
                                {t("confirmDelete.cancel")}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {exportOpen && (
                <ExportDialog
                    kind="clients"
                    initialRange={monthRange}
                    path="/api/v1/clients/export/pdf"
                    // same search as the screen; the PDF has every matching client, not just this page
                    extraParams={{ q: debouncedQuery }}
                    fallbackName="clients.pdf"
                    onClose={() => setExportOpen(false)}
                />
            )}
        </main>
    )
}
