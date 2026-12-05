import { resetState, storageBackend } from "../agent/lib/store.ts";

const url = process.env.SHOEBOX_PUBLIC_URL;
if (url && process.env.RESET_DEMO_SECRET && process.argv.includes("--remote")) {
  const res = await fetch(`${url.replace(/\/$/, "")}/api/reset-demo`, { method: "POST", headers: { Authorization: `Bearer ${process.env.RESET_DEMO_SECRET}` } });
  console.log(res.status, await res.text());
} else {
  const s = await resetState();
  console.log(`Reset ${s.name}: ${s.items.length} items, storage=${storageBackend()}`);
}
