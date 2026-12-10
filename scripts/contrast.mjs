// Usage: node scripts/contrast.mjs "#1F6F78" "#FFFBF3" [more fg bg pairs...]
// Prints the WCAG 2 contrast ratio for each foreground/background pair and whether it
// passes AA for body text (4.5:1) and for large text / UI parts (3:1).
const args = process.argv.slice(2);
if (args.length < 2 || args.length % 2) {
  console.error('Usage: node scripts/contrast.mjs "#fg" "#bg" [...]');
  process.exit(1);
}
const lum = (h) => {
  const c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
let fail = false;
for (let i = 0; i < args.length; i += 2) {
  const [fg, bg] = [args[i], args[i + 1]];
  if (!/^#[0-9a-fA-F]{6}$/.test(fg) || !/^#[0-9a-fA-F]{6}$/.test(bg)) { console.error(`bad colour: ${fg} ${bg}`); fail = true; continue; }
  const a = lum(fg), b = lum(bg);
  const r = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  const verdict = r >= 4.5 ? "AA text" : r >= 3 ? "AA large/UI only" : "FAIL";
  if (r < 3) fail = true;
  console.log(`${fg} on ${bg}: ${r.toFixed(2)}:1 ${verdict}`);
}
process.exit(fail ? 1 : 0);
