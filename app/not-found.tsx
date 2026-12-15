import Link from "next/link";
import { Glyph } from "@/components/shell/logo";
export default function NF() { return <div id="main" className="mx-auto max-w-xl px-5 py-24 text-center"><Glyph className="mx-auto size-12" /><h1 className="mt-5 text-xl font-semibold">Nothing at this address</h1><p className="mt-2 text-soft">The trade or page may have moved.</p><Link href="/" className="btn mt-6">Go to the start page</Link></div>; }
