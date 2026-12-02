import type { Metadata } from "next"
import { headers } from "next/headers"
import { notFound } from "next/navigation"
import { NextIntlClientProvider } from "next-intl"
import { getMessages } from "next-intl/server"

// Internal route: reached only as /admin, after src/proxy.ts confirmed an admin and set this header
// (it overwrites whatever the client sent). Opened directly, it doesn't exist.
export const metadata: Metadata = { title: "Bizly", robots: { index: false, follow: false } }

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
    if ((await headers()).get("x-bizly-admin-page") !== "1") notFound()
    // the root layout leaves the admin texts out (src/i18n/messages.ts); only this page gets them
    return <NextIntlClientProvider messages={await getMessages()}>{children}</NextIntlClientProvider>
}
