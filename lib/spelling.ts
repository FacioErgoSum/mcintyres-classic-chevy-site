// Spelling fixes for supplier part names. Golden Star's titles have typos ("Monut",
// "Piller") and the British "Moulding"; customers see ours fixed. Safe in the browser.
//
// The supplier's own spelling still finds a part in search (lib/catalog.ts matches
// both), and fitment and shipping are worked out from the supplier's title first.
// Add a fix here: [what's wrong (a whole word or phrase, any case), the right spelling].
const FIXES: [string, string][] = [
  ['Mouldings', 'Moldings'],
  ['Moulding', 'Molding'],
  ['Mldg', 'Molding'],
  ['Assebmly', 'Assembly'],
  ['Assyembly', 'Assembly'],
  ['Assy', 'Assembly'],
  ['Piller', 'Pillar'],
  ['Monut', 'Mount'],
  ['Truck Floor Jack', 'Trunk Floor Jack'],
  ['Foor', 'Floor'],
  ['Hinger', 'Hinge'],
  ['Chrone', 'Chrome'],
  ['Precent', 'Percent'],
  ['Silhoutte', 'Silhouette'],
  ['Mirrow', 'Mirror'],
  ['Mirro', 'Mirror'],
  ['Suburbn', 'Suburban'],
  ['Stle', 'Style'],
  ['Sheel', 'Shell'],
  ['Grillr', 'Grille'],
  ['Gille', 'Grille'],
  ['Satndard', 'Standard'],
  ['Chyenne', 'Cheyenne'],
  ['Disc Bracke', 'Disc Brake'],
  ['Bracke', 'Brace'],
  ['Bracr', 'Brace'],
  ['Bract', 'Brace'],
  ['B Ody', 'B Body'],
  ['Silveradoo', 'Silverado'],
  ['Couger', 'Cougar'],
  ['Doorskin', 'Door Skin'],
  ['Driprails', 'Drip Rails'],
  ['WheelArch', 'Wheel Arch'],
  ['Napoleonhat', 'Napoleon Hat'],
  ['Heavyduty', 'Heavy Duty'],
  ['Chanel', 'Channel'],
  ['Skelton', 'Skeleton'],
  ['Glover Box', 'Glove Box'],
  ['Matt Black', 'Matte Black'],
  ['Door Jam', 'Door Jamb'],
  ['Pig Tail', 'Pigtail'],
  ['Rocker Panes', 'Rocker Panels'],
];

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
const RULES = FIXES.map(([from, to]) => ({ re: new RegExp(`\\b${esc(from)}\\b`, 'gi'), to }));

// Keep the supplier's capitals: "MOULDING" → "MOLDING", "moulding" → "molding".
function matchCase(found: string, to: string): string {
  if (found === found.toUpperCase() && /[A-Z]/.test(found)) return to.toUpperCase();
  if (found === found.toLowerCase()) return to.toLowerCase();
  return to;
}

export function fixSpelling(text: string): string {
  let t = text;
  for (const { re, to } of RULES) t = t.replace(re, (m) => matchCase(m, to));
  return t;
}
