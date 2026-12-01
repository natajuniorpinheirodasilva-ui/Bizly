'use client'

import { useTranslations } from "next-intl"
import CommissionsPanel from "../analytics/_components/CommissionsPanel"

// A professional's own commissions. The API only returns their row; owners/admins use the Finance page.
export default function EarningsPage() {
    const t = useTranslations("earnings")
    return (
        <main className="space-y-6">
            <header>
                <h1 className="text-2xl font-bold tracking-tight text-foreground">{t("title")}</h1>
                <p className="mt-1 text-sm text-foreground-muted">{t("subtitle")}</p>
            </header>
            <CommissionsPanel mode="self" />
        </main>
    )
}
