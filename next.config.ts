import type { NextConfig } from "next";
const config: NextConfig = { serverExternalPackages: ["imapflow", "nodemailer", "mailparser"], poweredByHeader: false, turbopack: { root: import.meta.dirname } };
export default config;
