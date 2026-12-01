import Link from "next/link"
import { usePathname } from "next/navigation"
import { LayoutDashboard, Users, Scissors, Calendar, Settings, X, BarChart3, UserCog, Wallet } from "lucide-react"
import { useTranslations } from "next-intl"
import { useSession } from "@/components/Session"

type SidebarProps = {
    isOpen: boolean
    setIsOpen: (isOpen: boolean) => void
}

// labelKey points to the "nav" messages; "manager" items are for OWNER/ADMIN, "staff" items only for STAFF
const navItems = [
    { labelKey: "overview", href: "/dashboard", icon: LayoutDashboard, show: "all" },
    { labelKey: "schedule", href: "/dashboard/schedule", icon: Calendar, show: "all" },
    { labelKey: "clients", href: "/dashboard/clients", icon: Users, show: "all" },
    { labelKey: "services", href: "/dashboard/services", icon: Scissors, show: "all" },
    { labelKey: "earnings", href: "/dashboard/earnings", icon: Wallet, show: "staff" },
    { labelKey: "team", href: "/dashboard/team", icon: UserCog, show: "manager" },
    { labelKey: "analytics", href: "/dashboard/analytics", icon: BarChart3, show: "manager" },
    { labelKey: "settings", href: "/dashboard/settings", icon: Settings, show: "all" },
] as const

export default function Sidebar({ isOpen, setIsOpen }: SidebarProps) {
    const pathname = usePathname()
    const t = useTranslations("nav")
    const { me, isManager } = useSession()
    // until /me loads, show only what everyone sees
    const items = navItems.filter(item =>
        item.show === "all" || (me && (item.show === "manager" ? isManager : !isManager)))

    return (
        <>
            {/* mobile backdrop */}
            {isOpen && (
                <div
                    className="fixed inset-0 z-40 bg-black/50 backdrop-blur-sm lg:hidden"
                    onClick={() => setIsOpen(false)}
                />
            )}

            {/* sidebar component */}
            <aside
                className={`fixed inset-y-0 left-0 z-50 w-64 transform flex-col border-r border-border bg-surface transition-transform duration-300 lg:static lg:flex lg:translate-x-0 ${isOpen ? "translate-x-0 flex" : "-translate-x-full"
                    }`}
            >
                <div className="flex h-16 shrink-0 items-center justify-between px-6 border-b border-border">
                    <Link href="/dashboard" className="text-xl font-bold tracking-tight text-foreground">
                        Biz<span className="text-primary">ly</span>
                    </Link>

                    <button
                        aria-label={t("closeMenu")}
                        className="lg:hidden text-foreground-muted hover:text-foreground"
                        onClick={() => setIsOpen(false)}
                    >
                        <X className="h-5 w-5" />
                    </button>
                </div>

                <nav className="flex flex-1 flex-col gap-1 overflow-y-auto px-4 py-6">
                    {items.map((item) => {
                        const isActive = pathname === item.href
                        const link = (
                            <Link
                                key={item.href}
                                href={item.href}
                                onClick={() => setIsOpen(false)}
                                className={`flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors ${isActive
                                    ? "bg-primary/10 text-primary"
                                    : "text-foreground-muted hover:bg-surface-hover hover:text-foreground"
                                    }`}
                            >
                                <item.icon className={`h-5 w-5 ${isActive ? "text-primary" : "text-foreground-muted"}`} />
                                {t(item.labelKey)}
                            </Link>
                        )
                        // settings sits apart, at the bottom of the panel
                        return item.labelKey === "settings"
                            ? <div key={item.href} className="mt-auto border-t border-border pt-4">{link}</div>
                            : link
                    })}
                </nav>
            </aside>
        </>
    )
}
