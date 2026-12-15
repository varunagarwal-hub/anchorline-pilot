import Link from "next/link";
import { Tabs } from "@/components/tabs";
export default function L({ children }: { children: React.ReactNode }) { return <><Link href="/" className="text-sm">Anchorline Pilot</Link><h1 className="text-2xl font-semibold tracking-tight">Investment head</h1><Tabs />{children}</>; }
