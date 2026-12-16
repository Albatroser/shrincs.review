// Model of how the two readers of wots_c.kat classify lines, written from reading
// libshrincs test/wots/wots.c L63-77, L480-515 and test/spec/kat_to_v.awk L119-136
// at e33b4a62. It is a model of the cited lines, not the upstream code itself.
// Run: bun line_model.mjs
const KNOWN = new Set(["base_2b","F","PRF","T_sf","H_grind","wots_c_chain_iter","wots_c_grind_to_constant_sum","wots_c_map_digest","wots_c_pubkey_gen","wots_c_sign","wots_c_pubkey_from_sig"]);
const digits = (x) => [...x].flatMap((c) => [parseInt(c, 16)]);
// C reader: getline keeps the terminator; blank = first byte is \n or \r (wots.c L496).
function cReader(text) {
  const lines = text.match(/[^\n]*\n|[^\n]+$/g) ?? [];
  let fields = [], cases = 0;
  const check = () => {
    const m = Object.fromEntries(fields); // first occurrence wins in kat_field; later keys must not override
    for (const [k, v] of [...fields].reverse()) m[k] = v;
    if (!KNOWN.has(m.function)) return "reject: unknown function " + JSON.stringify(m.function);
    if (m.function === "base_2b") {
      if (!/^[0-9a-f]{32}$/.test(m.x ?? "") ) return "reject: bad x";
      if (m.output !== digits(m.x).join(" ")) return "reject: output mismatch";
    }
    cases++; return null;
  };
  for (const line of [...lines, null]) {
    const blank = line === null || line[0] === "\n" || line[0] === "\r";
    if (!blank && line[0] !== "#") {
      const i = line.indexOf(" = ");
      if (i < 0 || fields.length === 12) return "reject: kat_add returned -1 on " + JSON.stringify(line.slice(0, 20));
      const value = line.slice(i + 3).split(/[\r\n]/)[0];
      fields.push([line.slice(0, i), value]);
    } else if (blank && fields.length > 0) {
      const r = check(); if (r) return r; fields = [];
    }
  }
  return cases > 0 ? "accept (" + cases + " cases)" : "reject: no case agrees";
}
// awk reader: records split on \n, CR stays in the record; blank = /^[[:space:]]*$/ (kat_to_v.awk L121-128).
function awkReader(text) {
  const recs = text.split("\n"); if (recs[recs.length - 1] === "") recs.pop();
  let field = {}, cases = 0;
  const emit = () => {
    if (!("function" in field)) return null;
    if (!KNOWN.has(field.function)) return "reject: unknown function " + JSON.stringify(field.function);
    for (const n of ["x", "b", "outlen", "output"]) if (field.function === "base_2b") {
      const v = field[n]; if (v === undefined) return "reject: no field " + n;
      if (n === "x" && !/^([0-9a-f][0-9a-f])+$/.test(v)) return "reject: not a hex byte string";
      if (n !== "x" && !(n === "output" ? /^[0-9]+( [0-9]+)*$/ : /^[0-9]+$/).test(v)) return "reject: not an integer list: " + JSON.stringify(v);
    }
    cases++; field = {}; return null;
  };
  for (const r of recs) {
    if (r.startsWith("#")) continue;
    if (/^[ \t\n\v\f\r]*$/.test(r)) { const e = emit(); if (e) return e; continue; }
    const i = r.indexOf(" = "); if (i < 0) return "reject: not a 'name = value' line";
    const key = r.slice(0, i); if (key in field) return "reject: field " + key + " given twice";
    field[key] = r.slice(i + 3);
  }
  const e = emit(); if (e) return e;
  return cases > 0 ? "accept (" + cases + " cases)" : "reject: no case found";
}
const x = "00112233445566778899aabbccddeeff";
const body = (nl = "\n", extra = "") => ["function = base_2b", "x = " + x, "b = 4", "outlen = 32", extra && extra.replace("\n", nl), "output = " + digits(x).join(" ")].filter(Boolean).join(nl) + nl;
const two = (sep, nl = "\n") => body(nl) + sep + body(nl);
const probes = [
  ["two cases, empty separator, LF", two("\n")],
  ["two cases, CRLF everywhere", two("\r\n", "\r\n")],
  ["two cases, separator line is one space", two(" \n")],
  ["two cases, separator line is a tab", two("\t\n")],
  ["one case, 13 fields (12 allowed by the C table)", body("\n", Array.from({ length: 8 }, (_, i) => "extra" + i + " = 1").join("\n"))],
  ["one case, a field name given twice", body("\n", "b = 4")],
  ["stray block without a function line, then a case that lacks b", "b = 4\n\n" + body().replace("b = 4\n", "")],
  ["one case, no final newline", body().slice(0, -1)],
  ["one case, unused field with trailing CR, rest LF", body("\n", "note = y\r")],
];
for (const [name, t] of probes) console.log(name.padEnd(52), "| C:", cReader(t).padEnd(34), "| awk:", awkReader(t));
