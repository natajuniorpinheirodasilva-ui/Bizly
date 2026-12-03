'use client'

import { useEffect, useState } from "react"
import { toast } from "sonner"
import { useTranslations } from "next-intl"
import { apiFetch } from "@/lib/api"
import { useApiError } from "@/lib/apiError"
import { useSession } from "@/components/Session"
import type { TeamPermissions } from "@/lib/usePermissions"
import { Card, primaryButtonClass } from "./ui"

// What professionals may do. Only the owner changes it (admins see it read-only).
export default function PermissionsTab() {
    const t = useTranslations("settings.permissions")
    const tCommon = useTranslations("common")
    const apiError = useApiError()
    const { me } = useSession()
    const isOwner = me?.role === "OWNER"
    const [perms, setPerms] = useState<TeamPermissions | null>(null)
    const [saving, setSaving] = useState(false)

    useEffect(() => {
        let ignore = false
        apiFetch("/api/v1/settings/permissions")
            .then(res => (res.ok ? res.json() : null))
            .then(data => { if (!ignore && data) setPerms(data) })
            .catch(() => { if (!ignore) toast.error(tCommon("unexpectedError")) })
        return () => { ignore = true }
    }, [tCommon])

    async function save() {
        if (!perms) return
        setSaving(true)
        try {
            const res = await apiFetch("/api/v1/settings/permissions", { method: "PUT", body: JSON.stringify(perms) })
            if (!res.ok) {
                toast.error(apiError(await res.json().catch(() => null), tCommon("unexpectedError")))
                return
            }
            toast.success(t("saved"))
        } catch {
            toast.error(tCommon("unexpectedError"))
        } finally {
            setSaving(false)
        }
    }

    const rows = [
        ["staffEditOthers", "editOthers"],
        ["staffExportClients", "exportClients"],
    ] as const

    return (
        <Card
            title={t("title")}
            description={isOwner ? t("description") : t("ownerOnly")}
            footer={isOwner && (
                <button type="button" onClick={save} disabled={saving || !perms} className={primaryButtonClass}>
                    {saving ? tCommon("saving") : tCommon("save")}
                </button>
            )}
        >
            <div className="space-y-4">
                {rows.map(([key, label]) => (
                    <label key={key} className={`flex items-start gap-3 ${isOwner ? "cursor-pointer" : "cursor-not-allowed opacity-70"}`}>
                        <input type="checkbox" className="mt-1 h-4 w-4 accent-primary"
                            disabled={!isOwner || !perms} checked={perms?.[key] ?? false}
                            onChange={e => perms && setPerms({ ...perms, [key]: e.target.checked })} />
                        <span>
                            <span className="block text-sm font-medium text-foreground">{t(`${label}.title`)}</span>
                            <span className="block text-sm text-foreground-muted">{t(`${label}.hint`)}</span>
                        </span>
                    </label>
                ))}
            </div>
        </Card>
    )
}
