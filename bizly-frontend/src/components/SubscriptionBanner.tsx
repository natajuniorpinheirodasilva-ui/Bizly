'use client'

import { useEffect, useState } from "react"
import { apiFetch } from "@/lib/api"

type Subscription = {
    status: "TRIALING" | "ACTIVE" | "PAST_DUE" | "CANCELED"
    trial_ends_at: string | null
    access: "full" | "read_only"
}

const DAY_MS = 24 * 60 * 60 * 1000

// Shows trial days left, a payment warning or the read-only notice. Hidden for active plans.
export default function SubscriptionBanner() {
    const [sub, setSub] = useState<Subscription | null>(null)
    const [daysLeft, setDaysLeft] = useState<number>(0)

    useEffect(() => {
        let ignore = false
        apiFetch("/api/v1/subscription")
            .then(res => (res.ok ? res.json() : null))
            .then((data: Subscription | null) => {
                if (ignore || !data) return
                if (data.trial_ends_at) {
                    setDaysLeft(Math.max(1, Math.ceil((new Date(data.trial_ends_at).getTime() - Date.now()) / DAY_MS)))
                }
                setSub(data)
            })
            .catch(() => {})
        return () => { ignore = true }
    }, [])

    if (!sub) return null

    if (sub.access === "read_only") {
        return (
            <div role="alert" className="border-b border-danger-border bg-danger-light px-4 py-2.5 text-sm text-danger-dark sm:px-6 lg:px-8">
                Your subscription is inactive. You can still view your data, but changes are blocked until you choose a plan.
            </div>
        )
    }

    if (sub.status === "PAST_DUE") {
        return (
            <div role="alert" className="border-b border-danger-border bg-danger-light px-4 py-2.5 text-sm text-danger-dark sm:px-6 lg:px-8">
                We couldn&apos;t process your last payment. Update your payment method to keep full access.
            </div>
        )
    }

    if (sub.status === "TRIALING" && sub.trial_ends_at) {
        return (
            <div className="border-b border-primary-border bg-primary-light px-4 py-2.5 text-sm text-primary-dark sm:px-6 lg:px-8">
                {daysLeft === 1 ? "Last day of your free trial." : `${daysLeft} days left in your free trial.`}
            </div>
        )
    }

    return null
}
