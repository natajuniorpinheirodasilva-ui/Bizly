'use client'

import { createContext, useContext, useEffect, useState } from "react"
import { apiFetch } from "@/lib/api"

export type Role = "OWNER" | "ADMIN" | "STAFF"

export type Me = {
    id: string
    name: string
    email: string
    role: Role
    company_id: string
    company_name?: string
    locale: string
}

type Session = {
    me: Me | null
    // owner and admins manage the business; staff only use schedule and clients.
    // This only hides screens: the API enforces the same rule on every request.
    isManager: boolean
}

const SessionContext = createContext<Session>({ me: null, isManager: false })

export function SessionProvider({ children }: { children: React.ReactNode }) {
    const [me, setMe] = useState<Me | null>(null)

    useEffect(() => {
        let ignore = false
        apiFetch("/api/v1/auth/me")
            .then(res => (res.ok ? res.json() : null))
            .then(data => { if (!ignore) setMe(data) })
            .catch(() => {})
        return () => { ignore = true }
    }, [])

    const isManager = me?.role === "OWNER" || me?.role === "ADMIN"
    return <SessionContext.Provider value={{ me, isManager }}>{children}</SessionContext.Provider>
}

export function useSession() {
    return useContext(SessionContext)
}
