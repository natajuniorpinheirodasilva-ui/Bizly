'use client'

import { useEffect, useState } from "react"
import { apiFetch } from "@/lib/api"

// Team permissions chosen by the owner (GET /settings/permissions). The screens only follow them;
// the API enforces the same rules.
export type TeamPermissions = { staffExportClients: boolean; staffEditOthers: boolean }

export function usePermissions() {
    const [perms, setPerms] = useState<TeamPermissions | null>(null)
    useEffect(() => {
        let ignore = false
        apiFetch("/api/v1/settings/permissions")
            .then(res => (res.ok ? res.json() : null))
            .then(data => { if (!ignore && data) setPerms(data) })
            .catch(() => {})
        return () => { ignore = true }
    }, [])
    return perms
}
