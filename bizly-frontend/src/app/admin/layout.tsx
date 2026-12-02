import type { Metadata } from "next"

// not linked anywhere and never indexed; the API answers 404 to anyone who isn't an admin
export const metadata: Metadata = { title: "Bizly", robots: { index: false, follow: false } }

export default function AdminLayout({ children }: { children: React.ReactNode }) {
    return children
}
