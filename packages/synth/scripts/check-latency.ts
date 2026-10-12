import { fixtures, measure } from "../test/latency-fixtures.ts";
console.log("| Fixture | Master impulse sample(s) | Reported latency | Key error | Strip samples |");
console.log("|---|---|---|---|---|");
for (const f of fixtures) {
  const m = measure(f.song);
  console.log(`| ${f.name} | ${m.master.join(", ")} | ${m.c.latency} | ${m.keyError} | ${Object.entries(m.taps).filter(([k]) => k.endsWith("/strip")).map(([k, v]) => `${k}: ${v.join(",")}`).join("; ")} |`);
}
