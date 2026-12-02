import Link from "next/link"
import Image from "next/image"
import { Check } from "lucide-react"
import { getFormatter, getTranslations } from "next-intl/server"
import SiteHeader from "@/components/landing/SiteHeader"
import HeroDemo from "@/components/landing/HeroDemo"
import FeatureShowcase from "@/components/landing/FeatureShowcase"
import Footer from "@/components/Footer"

type Plan = {
    id: "SOLO" | "TEAM" | "BUSINESS"
    price: { currency: string; base: number } | null
}

// Prices come from the API (plan_prices). Only BRL for now; if the API is down the table shows no price.
// The timeout keeps the landing fast when a free-tier API is still waking up.
async function getPlans(): Promise<Plan[]> {
    const api = process.env.API_URL || process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:8080"
    try {
        const res = await fetch(`${api}/api/v1/plans?currency=BRL`, {
            next: { revalidate: 3600 },
            signal: AbortSignal.timeout(8000),
        })
        if (!res.ok) return []
        return await res.json()
    } catch {
        return []
    }
}

// photos: public/landing (credits in public/landing/CREDITS.md)
const tiles = [
    { id: "barbershop", src: "/landing/tile-barbershop.jpg" },
    { id: "salon", src: "/landing/tile-salon.jpg" },
    { id: "nails", src: "/landing/tile-nails.jpg" },
] as const

const planIds = ["SOLO", "TEAM", "BUSINESS"] as const
const steps = ["services", "team", "link"] as const
const faqs = ["card", "trialEnd", "app", "fit", "staff", "quota", "data"] as const
// rows of the plan comparison; each plan's value is a translation key under landing.plans.values
const planRows = ["staff", "bookings", "commissions", "pdf", "basics"] as const

const primaryCta = "inline-flex items-center justify-center rounded-xl bg-primary px-6 py-3.5 text-base font-semibold text-white shadow-[0_10px_24px_-12px_color-mix(in_oklab,var(--primary)_70%,transparent)] transition hover:bg-primary-hover hover:shadow-[0_16px_32px_-14px_color-mix(in_oklab,var(--primary)_80%,transparent)] motion-safe:hover:-translate-y-0.5 active:translate-y-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"

export default async function Home() {
    const t = await getTranslations("landing")
    const format = await getFormatter()
    const plans = await getPlans()

    const priceOf = (id: string) => {
        const p = plans.find(plan => plan.id === id)?.price
        return p ? format.number(p.base, { style: "currency", currency: p.currency }) : null
    }

    return (
        <div className="flex min-h-screen flex-col bg-background text-foreground">
            <SiteHeader />

            <main className="flex-1">
                {/* hero: a real barbershop, and the booking that just arrived from the link */}
                <section className="mx-auto grid max-w-6xl gap-12 px-4 pt-12 pb-20 sm:px-6 lg:grid-cols-[1.05fr_0.95fr] lg:items-center lg:gap-16 lg:pt-16 lg:pb-24">
                    <div>
                        <h1 className="font-display text-[2.6rem] font-extrabold leading-[1.05] tracking-tight text-ink sm:text-6xl lg:text-[3.5rem] xl:text-[4rem]">
                            {t("hero.title")}
                        </h1>
                        <p className="mt-6 max-w-[34rem] text-lg leading-relaxed text-foreground-muted">
                            {t("hero.subtitle")}
                        </p>
                        <div className="mt-8">
                            <Link href="/register" className={primaryCta}>{t("cta")}</Link>
                        </div>
                        <ul className="mt-7 grid max-w-lg gap-x-6 gap-y-2.5 text-sm text-foreground sm:grid-cols-2">
                            {(t.raw("trust") as string[]).map(item => (
                                <li key={item} className="flex items-center gap-2">
                                    <Check className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
                                    {item}
                                </li>
                            ))}
                        </ul>
                    </div>

                    <div className="relative mx-auto w-full max-w-md lg:max-w-none">
                        <Image
                            src="/landing/hero-barber.jpg"
                            alt={t("heroPhotoAlt")}
                            width={1100}
                            height={1375}
                            priority
                            sizes="(min-width: 1024px) 480px, (min-width: 640px) 448px, 100vw"
                            className="aspect-4/5 w-full rounded-4xl object-cover"
                        />
                        {/* the booking that came in through the link: the highlighter marks it, as in the schedule */}
                        <div className="absolute -bottom-6 left-4 right-4 rounded-2xl border border-border bg-surface p-4 shadow-[0_24px_48px_-24px_rgba(42,31,27,0.55)] sm:-left-8 sm:right-auto sm:w-80">
                            <div className="flex items-center gap-3">
                                <span className="rounded-md bg-highlight px-2.5 py-1.5 font-display text-lg font-bold tabular-nums text-highlight-foreground">
                                    {t("heroCard.time")}
                                </span>
                                <div className="min-w-0">
                                    <p className="font-semibold text-foreground">{t("heroCard.title")}</p>
                                    <p className="text-sm text-foreground-muted">{t("heroCard.text")}</p>
                                </div>
                            </div>
                        </div>
                    </div>
                </section>

                {/* the interactive demo: the visitor books like a client would */}
                <section className="border-t border-border bg-surface">
                    <div className="mx-auto max-w-4xl px-4 py-20 sm:px-6 lg:py-24">
                        <h2 className="font-display text-3xl font-bold tracking-tight text-ink sm:text-4xl">{t("tryIt.title")}</h2>
                        <p className="mt-3 max-w-2xl text-lg text-foreground-muted">{t("tryIt.subtitle")}</p>
                        <div className="mt-10">
                            <HeroDemo />
                        </div>
                    </div>
                </section>

                {/* who it is for: three photos, then the rest of the trades; hovering one runs the highlighter */}
                <section className="border-t border-border">
                    <div className="mx-auto max-w-6xl px-4 py-20 sm:px-6 lg:py-24">
                        <h2 className="font-display text-3xl font-bold tracking-tight text-ink sm:text-4xl">{t("band.title")}</h2>
                        <ul className="mt-10 grid gap-6 sm:grid-cols-3">
                            {tiles.map(tile => (
                                <li key={tile.id}>
                                    <Image
                                        src={tile.src}
                                        alt={t(`tiles.${tile.id}.alt`)}
                                        width={800}
                                        height={1000}
                                        sizes="(min-width: 1152px) 352px, (min-width: 640px) 31vw, 100vw"
                                        className="aspect-4/5 w-full rounded-2xl object-cover"
                                    />
                                    <p className="mt-3 font-display text-xl font-bold text-ink">{t(`tiles.${tile.id}.label`)}</p>
                                </li>
                            ))}
                        </ul>
                        <h3 className="mt-14 text-base font-semibold text-foreground-muted">{t("othersTitle")}</h3>
                        <p className="mt-3 flex flex-wrap gap-x-5 gap-y-1 font-display text-2xl font-bold leading-snug text-ink sm:text-3xl">
                            {(t.raw("band.types") as string[]).slice(3).map(type => (
                                <span key={type} className="cursor-default rounded bg-[linear-gradient(var(--highlight),var(--highlight))] bg-[length:0%_70%] bg-[position:0_85%] bg-no-repeat px-1 transition-[background-size,color] duration-300 hover:bg-[length:100%_70%] hover:text-highlight-foreground">
                                    {type}
                                </span>
                            ))}
                        </p>
                    </div>
                </section>

                {/* what replaces the paper book */}
                <section id="recursos" className="scroll-mt-20 border-t border-border bg-surface">
                    <div className="mx-auto max-w-6xl px-4 py-20 sm:px-6 lg:py-24">
                        <h2 className="max-w-2xl font-display text-3xl font-bold tracking-tight text-ink sm:text-4xl">
                            {t("features.title")}
                        </h2>
                        <p className="mt-4 max-w-2xl text-lg text-foreground-muted">{t("features.subtitle")}</p>
                        <FeatureShowcase />
                    </div>
                </section>

                {/* getting started: a real sequence, so it is numbered */}
                <section className="border-t border-border">
                    <div className="mx-auto max-w-6xl px-4 py-20 sm:px-6 lg:py-24">
                        <h2 className="font-display text-3xl font-bold tracking-tight text-ink sm:text-4xl">{t("steps.title")}</h2>
                        <ol className="mt-12 grid gap-10 md:grid-cols-3">
                            {steps.map((s, i) => (
                                <li key={s} className="group flex gap-4">
                                    <span className="font-display text-5xl font-extrabold leading-none text-primary-muted transition-colors group-hover:text-primary" aria-hidden="true">{i + 1}</span>
                                    <div>
                                        <h3 className="font-display text-lg font-bold text-foreground">{t(`steps.items.${s}.title`)}</h3>
                                        <p className="mt-1.5 leading-relaxed text-foreground-muted">{t(`steps.items.${s}.text`)}</p>
                                    </div>
                                </li>
                            ))}
                        </ol>
                    </div>
                </section>

                {/* plans: a comparison table on wide screens, one block per plan on phones */}
                <section id="planos" className="scroll-mt-20 border-t border-border bg-surface">
                    <div className="mx-auto max-w-6xl px-4 py-20 sm:px-6 lg:py-24">
                        <h2 className="font-display text-3xl font-bold tracking-tight text-ink sm:text-4xl">{t("plans.title")}</h2>
                        <p className="mt-4 max-w-2xl text-lg text-foreground-muted">{t("plans.subtitle")}</p>

                        <table className="mt-12 hidden w-full table-fixed border-collapse text-left md:table">
                            <caption className="sr-only">{t("plans.title")}</caption>
                            <thead>
                                <tr className="border-b-2 border-ink">
                                    <td className="w-[28%]" />
                                    {planIds.map(id => (
                                        <th key={id} scope="col" className="px-4 pb-4 align-bottom">
                                            <span className="block font-display text-xl font-bold text-ink">{t(`plans.names.${id}`)}</span>
                                            <span className="mt-1 block text-foreground">
                                                {priceOf(id)
                                                    ? <><span className="font-display text-3xl font-extrabold">{priceOf(id)}</span> <span className="text-sm text-foreground-muted">{t("plans.perMonth")}</span></>
                                                    : <span className="text-sm text-foreground-muted">{t("plans.priceUnavailable")}</span>}
                                            </span>
                                        </th>
                                    ))}
                                </tr>
                            </thead>
                            <tbody>
                                {planRows.map(row => (
                                    <tr key={row} className="border-b border-border transition-colors hover:bg-background">
                                        <th scope="row" className="py-4 pr-4 font-medium text-foreground-muted">{t(`plans.rows.${row}`)}</th>
                                        {planIds.map(id => (
                                            <td key={id} className="px-4 py-4 text-foreground">{t(`plans.values.${id}.${row}`)}</td>
                                        ))}
                                    </tr>
                                ))}
                            </tbody>
                        </table>

                        <div className="mt-10 grid gap-8 md:hidden">
                            {planIds.map(id => (
                                <div key={id} className="border-t-2 border-ink pt-4">
                                    <div className="flex items-baseline justify-between gap-3">
                                        <h3 className="font-display text-xl font-bold text-ink">{t(`plans.names.${id}`)}</h3>
                                        <p className="text-foreground">
                                            {priceOf(id)
                                                ? <><span className="font-display text-2xl font-extrabold">{priceOf(id)}</span> <span className="text-sm text-foreground-muted">{t("plans.perMonth")}</span></>
                                                : <span className="text-sm text-foreground-muted">{t("plans.priceUnavailable")}</span>}
                                        </p>
                                    </div>
                                    <dl className="mt-3 divide-y divide-border">
                                        {planRows.map(row => (
                                            <div key={row} className="flex justify-between gap-4 py-2.5 text-sm">
                                                <dt className="text-foreground-muted">{t(`plans.rows.${row}`)}</dt>
                                                <dd className="text-right text-foreground">{t(`plans.values.${id}.${row}`)}</dd>
                                            </div>
                                        ))}
                                    </dl>
                                </div>
                            ))}
                        </div>

                        <p className="mt-8 max-w-3xl text-sm leading-relaxed text-foreground-muted">
                            {t("plans.overage", { price: format.number(0.15, { style: "currency", currency: "BRL" }) })}
                        </p>
                        <div className="mt-8 flex flex-wrap items-center gap-x-5 gap-y-3">
                            <Link href="/register" className={primaryCta}>{t("cta")}</Link>
                            <p className="text-sm text-foreground-muted">{t("plans.trialNote")}</p>
                        </div>
                    </div>
                </section>

                <section id="perguntas" className="scroll-mt-20 border-t border-border">
                    <div className="mx-auto grid max-w-6xl gap-10 px-4 py-20 sm:px-6 lg:grid-cols-[1fr_2fr] lg:py-24">
                        <h2 className="font-display text-3xl font-bold tracking-tight text-ink sm:text-4xl">{t("faq.title")}</h2>
                        <div className="divide-y divide-border border-y border-border">
                            {faqs.map(q => (
                                <details key={q} className="group py-1">
                                    <summary className="flex cursor-pointer list-none items-center justify-between gap-4 py-4 font-semibold text-foreground transition-colors hover:text-primary focus-visible:outline-2 focus-visible:outline-primary [&::-webkit-details-marker]:hidden">
                                        {t(`faq.items.${q}.q`)}
                                        <span className="text-xl leading-none text-foreground-subtle transition-transform group-open:rotate-45 group-hover:text-primary" aria-hidden="true">+</span>
                                    </summary>
                                    <p className="max-w-[40rem] pb-5 leading-relaxed text-foreground-muted">{t(`faq.items.${q}.a`)}</p>
                                </details>
                            ))}
                        </div>
                    </div>
                </section>

                {/* closing call over the shop floor; the photo is always dark, so colors are fixed here */}
                <section className="relative isolate overflow-hidden border-t border-border text-[#faf9f7]">
                    <Image
                        src="/landing/final-interior.jpg"
                        alt={t("finalPhotoAlt")}
                        fill
                        sizes="100vw"
                        className="-z-10 object-cover"
                    />
                    <div className="absolute inset-0 -z-10 bg-[#2a1f1b]/80" aria-hidden="true" />
                    <div className="mx-auto max-w-6xl px-4 py-24 sm:px-6 lg:py-32">
                        <h2 className="max-w-3xl text-balance font-display text-4xl font-extrabold tracking-tight sm:text-5xl">{t("final.title")}</h2>
                        <p className="mt-4 max-w-xl text-lg text-[#e8ded7]">{t("finalSubtitle")}</p>
                        <div className="mt-9 flex flex-wrap items-center gap-x-5 gap-y-3">
                            <Link href="/register" className="inline-flex items-center justify-center rounded-xl bg-[#faf9f7] px-6 py-3.5 text-base font-semibold text-[#2a1f1b] transition hover:bg-highlight hover:text-highlight-foreground motion-safe:hover:-translate-y-0.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#faf9f7]">
                                {t("cta")}
                            </Link>
                            <p className="text-sm text-[#e8ded7]">{t("ctaNote")}</p>
                        </div>
                    </div>
                </section>
            </main>

            <Footer />
        </div>
    )
}
