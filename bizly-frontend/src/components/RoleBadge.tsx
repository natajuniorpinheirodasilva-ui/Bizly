import { useTranslations } from "next-intl"
import type { Role } from "@/components/Session"

// one color per role, readable in light and dark themes
const STYLES: Record<Role, string> = {
    OWNER: "bg-amber-500/15 text-amber-700 dark:text-amber-300 ring-amber-500/30",
    ADMIN: "bg-blue-500/15 text-blue-700 dark:text-blue-300 ring-blue-500/30",
    STAFF: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 ring-emerald-500/30",
}

export default function RoleBadge({ role, className = "" }: { role: Role; className?: string }) {
    const t = useTranslations("team.roles")
    return (
        <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${STYLES[role]} ${className}`}>
            {t(role)}
        </span>
    )
}
