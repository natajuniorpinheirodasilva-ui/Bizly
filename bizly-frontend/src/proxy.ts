import { NextResponse } from "next/server"
import type { NextRequest } from "next/server"

// The API sets this HttpOnly cookie at login. Its presence only decides where to send the visitor;
// whether the session is still valid is checked by the API on every call.
const SESSION_COOKIE = "bizly_session"
// internal route of the platform admin page (src/app/admin-area) and the header that unlocks it; keep in
// sync with next.config.ts and src/app/admin-area/layout.tsx
const ADMIN_PAGE = "/admin-area"
const ADMIN_HEADER = "x-bizly-admin-page"

// Asks the API whether this visitor is a platform admin. The API answers 404 to non-admins,
// 401 admin.step_up_required to admins who still need the 2FA code, 200 after it. Any other 401
// (invalid or expired session) or error counts as "no".
async function isAdmin(request: NextRequest): Promise<boolean> {
    const api = process.env.API_URL || process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:8080"
    try {
        const res = await fetch(`${api}/api/v1/admin/overview`, {
            headers: { cookie: request.headers.get("cookie") ?? "" },
            cache: "no-store",
            signal: AbortSignal.timeout(60_000), // a free-tier API may still be waking up
        })
        if (res.status === 200) return true
        if (res.status !== 401) return false
        const body = await res.json().catch(() => null)
        return body?.code === "admin.step_up_required"
    } catch {
        return false
    }
}

export async function proxy(request: NextRequest) {
    const hasSession = request.cookies.has(SESSION_COOKIE)
    const { pathname } = request.nextUrl

    // The admin page lives at an internal route that next.config.ts maps /admin to only when this header says
    // "1". It is always overwritten here, so a client can't send it. Anyone else finds no /admin route at all
    // and gets Next's real 404 (same page, status and HTML as any unknown URL).
    if (pathname === "/admin" || pathname === ADMIN_PAGE) {
        const allowed = pathname === "/admin" && hasSession && await isAdmin(request)
        const headers = new Headers(request.headers)
        headers.set(ADMIN_HEADER, allowed ? "1" : "0")
        return NextResponse.next({ request: { headers } })
    }

    if (hasSession && pathname === "/") {
        return NextResponse.redirect(new URL("/dashboard", request.url))
    }

    if (!hasSession && pathname.startsWith("/dashboard")) {
        return NextResponse.redirect(new URL("/", request.url))
    }

    return NextResponse.next()
}

export const config = {
    matcher: ["/", "/dashboard/:path*", "/admin", "/admin-area"],
}
