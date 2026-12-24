import type { Metadata } from "next";
import Link from "next/link";
import { Nav } from "@/components/nav";
import { Footer } from "@/components/footer";

export const metadata: Metadata = {
  title: "Thank you",
  description: "Your CC Commander checkout was submitted.",
  robots: { index: false, follow: false },
};

// Makes no claim that the payment settled: anyone can open this page, and only Stripe's webhook changes a plan.
export default function ThankYouPage() {
  return (
    <>
      <Nav />
      <main className="pt-24 max-w-2xl mx-auto px-4 py-16">
        <h1 className="text-4xl sm:text-5xl font-bold mb-6 tracking-tight">
          Thank you
        </h1>
        <p className="text-zinc-400 mb-4">
          Your plan becomes active on your CC Commander account once Stripe
          confirms the payment.
        </p>
        <p className="text-zinc-400 mb-10">
          If your plan has not changed within a day, email{" "}
          <a href="mailto:hello@commanderplugin.com" className="underline hover:text-white">
            hello@commanderplugin.com
          </a>
          .
        </p>
        <Link href="/" className="underline hover:text-white">
          Back to the home page
        </Link>
      </main>
      <Footer />
    </>
  );
}
