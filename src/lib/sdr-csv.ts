export type ParsedCsv = { headers: Array<string>; rows: Array<Array<string>> };

function detectDelimiter(line: string) {
  const candidates = ["\t", ";", ","];
  return candidates.sort((a, b) => line.split(b).length - line.split(a).length)[0];
}

export function parseDelimited(text: string): ParsedCsv {
  const clean = text.replace(/^\uFEFF/, "");
  const delimiter = detectDelimiter(clean.split(/\r?\n/, 1)[0] ?? "");
  const records: Array<Array<string>> = [];
  let record: Array<string> = [];
  let field = "";
  let quoted = false;
  for (let index = 0; index < clean.length; index += 1) {
    const char = clean[index];
    if (char === '"') {
      if (quoted && clean[index + 1] === '"') {
        field += '"';
        index += 1;
      } else quoted = !quoted;
    } else if (char === delimiter && !quoted) {
      record.push(field.trim());
      field = "";
    } else if ((char === "\n" || char === "\r") && !quoted) {
      if (char === "\r" && clean[index + 1] === "\n") index += 1;
      record.push(field.trim());
      field = "";
      if (record.some(Boolean)) records.push(record);
      record = [];
    } else field += char;
  }
  if (quoted) throw new Error("Arquivo CSV com aspas não fechadas.");
  record.push(field.trim());
  if (record.some(Boolean)) records.push(record);
  const headers = records.shift() ?? [];
  return { headers, rows: records.map((row) => headers.map((_, index) => row[index] ?? "")) };
}
