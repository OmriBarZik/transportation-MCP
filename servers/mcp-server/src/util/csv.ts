/**
 * Lenient RFC 4180-ish CSV parser (quoted fields, escaped quotes, CRLF, BOM).
 * Returns one object per data row, keyed by the trimmed header names.
 */
export function parseCsv(input: string): Record<string, string>[] {
  const text = input.charCodeAt(0) === 0xfeff ? input.slice(1) : input;
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  for (let index = 0; index < text.length; index++) {
    const char = text[index];
    if (inQuotes) {
      if (char === '"') {
        if (text[index + 1] === '"') {
          field += '"';
          index++;
        } else {
          inQuotes = false;
        }
      } else {
        field += char;
      }
    } else if (char === '"' && field === "") {
      // Quotes are only special at the start of a field; MOT data contains
      // stray quote characters inside unquoted fields (e.g. abbreviations).
      inQuotes = true;
    } else if (char === ",") {
      row.push(field);
      field = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && text[index + 1] === "\n") {
        index++;
      }
      row.push(field);
      field = "";
      if (row.length > 1 || row[0] !== "") {
        rows.push(row);
      }
      row = [];
    } else {
      field += char;
    }
  }
  if (field !== "" || row.length) {
    row.push(field);
    rows.push(row);
  }
  const [header, ...data] = rows;
  if (!header) {
    return [];
  }
  const keys = header.map((name) => name.trim());
  return data.map((values) => {
    const record: Record<string, string> = {};
    for (let column = 0; column < keys.length; column++) {
      record[keys[column]] = (values[column] ?? "").trim();
    }
    return record;
  });
}
