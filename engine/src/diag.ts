import { parseScript } from './parsers/scriptParser.js';

// the exact patterns from the Policy flows
const samples = [
  `double u_premium=Double.parseDouble(unallocated_premium)`,
  `let x = (categoryValue == null) || (categoryValue.trim().isEmpty())`,
  `renewEffectiveDate = WebUI.getText(effectiveDateObject, FailureHandling.OPTIONAL) ?: ''`,
  `int count = list.size()`,
];
for (const s of samples) {
  const steps = parseScript(s);
  console.log(JSON.stringify(s));
  console.log('  ->', steps.map((x) => x.kind).join(','), JSON.stringify(steps[0]));
}
