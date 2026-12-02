import { cookies } from "next/headers"
import NotFoundView from "@/components/NotFoundView"

// unknown URLs, notFound() anywhere, and /admin for anyone who isn't an admin
export default async function NotFound() {
    // same check as proxy.ts: with a session cookie the landing page redirects to the dashboard anyway
    const loggedIn = (await cookies()).has("bizly_session")
    return <NotFoundView loggedIn={loggedIn} />
}
