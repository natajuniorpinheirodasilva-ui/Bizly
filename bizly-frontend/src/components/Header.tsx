import { Menu, LogOut } from "lucide-react"
import { useRouter } from "next/navigation"
import { useState, useRef, useEffect } from "react"
import { useTranslations } from "next-intl"
import LocaleSwitcher from "@/components/LocaleSwitcher"
import ThemeToggle from "@/components/ThemeToggle"
import FeedbackButton from "@/components/FeedbackButton"
import NotificationBell from "@/components/NotificationBell"
import { disablePush } from "@/lib/push"
import RoleBadge from "@/components/RoleBadge"
import { useSession } from "@/components/Session"
import { logout } from "@/lib/api"

type HeaderProps = {
    setIsOpen: (isOpen: boolean) => void
}

// "Carlos Mendes" -> "CM", "Ana" -> "A"
function initials(name: string) {
    const parts = name.trim().split(/\s+/).filter(Boolean)
    if (parts.length === 0) return "?"
    const first = parts[0][0]
    const last = parts.length > 1 ? parts[parts.length - 1][0] : ""
    return (first + last).toUpperCase()
}

export default function Header({ setIsOpen }: HeaderProps) {
    const router = useRouter()
    const t = useTranslations()
    const { me } = useSession()
    const [isDropdownOpen, setIsDropdownOpen] = useState(false)
    const dropdownRef = useRef<HTMLDivElement>(null)

    useEffect(() => {
        function handleClickOutside(event: MouseEvent) {
            if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
                setIsDropdownOpen(false)
            }
        }
        document.addEventListener("mousedown", handleClickOutside)
        return () => document.removeEventListener("mousedown", handleClickOutside)
    }, [])

    async function handleLogout() {
        // a shared device stops getting this person's notifications
        await disablePush().catch(() => undefined)
        await logout()
        router.push("/login")
        router.refresh()
    }

    return (
        <header className="sticky top-0 z-30 flex h-16 shrink-0 items-center justify-between border-b border-border bg-surface px-4 shadow-sm sm:px-6 lg:px-8">
            <div className="flex min-w-0 items-center gap-4">
                <button
                    type="button"
                    aria-label={t("nav.openMenu")}
                    className="text-foreground-muted hover:text-foreground lg:hidden"
                    onClick={() => setIsOpen(true)}
                >
                    <Menu className="h-6 w-6" />
                </button>
                <h2 className="hidden truncate text-lg font-semibold text-foreground sm:block">
                    {me?.company_name || t("header.workspace")}
                </h2>
            </div>

            <div className="relative flex items-center gap-2" ref={dropdownRef}>
                <FeedbackButton />
                <NotificationBell />
                <ThemeToggle />
                <button
                    aria-label={t("header.accountMenu")}
                    aria-expanded={isDropdownOpen}
                    onClick={() => setIsDropdownOpen(!isDropdownOpen)}
                    className="flex items-center gap-3 rounded-full py-1 pl-1 pr-1 transition-colors hover:bg-background sm:pr-3 cursor-pointer"
                >
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary/10 text-sm font-semibold text-primary">
                        {me ? initials(me.name) : ""}
                    </span>
                    {me && (
                        <span className="hidden min-w-0 flex-col items-start text-left sm:flex">
                            <span className="max-w-40 truncate text-sm font-medium leading-tight text-foreground">{me.name}</span>
                            <RoleBadge role={me.role} className="mt-0.5 px-1.5 py-0 text-[11px]" />
                        </span>
                    )}
                </button>

                {isDropdownOpen && (
                    <div className="absolute right-0 top-full mt-2 w-64 rounded-xl border border-border bg-surface py-1 shadow-lg">
                        <div className="mb-1 border-b border-border px-4 py-3">
                            <p className="text-xs text-foreground-muted">{t("header.signedInAs")}</p>
                            <p className="truncate text-sm font-medium text-foreground">{me?.name ?? t("header.myAccount")}</p>
                            {me && <p className="truncate text-xs text-foreground-muted">{me.email}</p>}
                            {me && (
                                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                                    <RoleBadge role={me.role} />
                                    {me.company_name && <span className="truncate text-xs text-foreground-muted">{me.company_name}</span>}
                                </div>
                            )}
                        </div>
                        <div className="px-4 py-2 text-foreground-muted">
                            <LocaleSwitcher />
                        </div>
                        <button
                            onClick={handleLogout}
                            className="flex w-full items-center gap-2 px-4 py-2 text-sm text-red-500 hover:bg-red-500/10 transition-colors cursor-pointer"
                        >
                            <LogOut className="h-4 w-4" />
                            {t("header.logout")}
                        </button>
                    </div>
                )}
            </div>
        </header>
    )
}
