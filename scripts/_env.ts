import { config } from "dotenv";
config({ path: ".env.local", quiet: true });
/** Scripts use the dev database unless --prod is given. Test and live are never mixed by accident. */
export const PROD = process.argv.includes("--prod");
if (!PROD) { if (!process.env.DATABASE_URL_DEV) throw new Error("DATABASE_URL_DEV is missing in .env.local"); process.env.DATABASE_URL = process.env.DATABASE_URL_DEV; }
console.log(`[database: ${PROD ? "PRODUCTION (main)" : "dev"}]`);
