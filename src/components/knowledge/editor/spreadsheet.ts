import { closeHistory } from "@milkdown/kit/prose/history";
import { Fragment, Slice, type Node as ProseNode, type Schema } from "@milkdown/kit/prose/model";
import { TextSelection } from "@milkdown/kit/prose/state";
import type { EditorView } from "@milkdown/kit/prose/view";
import { columnCount, locateCell } from "./table-actions";

// A rectangular clipboard range. Leave ordinary tab-indented text, ragged rows and
// very large pastes to the editor. Excel quotes fields containing tabs or line breaks.
export function spreadsheetRows(text: string, inTable: boolean): string[][] | null {
  if (!text.includes("\t") || text.length > 500_000) return null;
  const source = text.replace(/\r\n?/g, "\n").replace(/\n$/, "");
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i <= source.length; i++) {
    const ch = source[i];
    if (quoted) {
      if (ch !== '"') field += ch;
      else if (source[i + 1] === '"') { field += '"'; i++; }
      else quoted = false;
    } else if (ch === '"' && !field) quoted = true;
    else if (ch === "\t" || ch === "\n" || ch === undefined) {
      row.push(field);
      field = "";
      if (ch === "\t") continue;
      if (row.length < 2 || (rows.length && row.length !== rows[0].length) || (rows.length + 1) * row.length > 10000) return null;
      rows.push(row);
      row = [];
    } else field += ch;
  }
  if (quoted || !rows.length || (!inTable && (rows.length < 2 || rows.every(line => !line[0])))) return null;
  return rows;
}

function grid(schema: Schema, rows: string[][], table?: ProseNode, startRow = 0, startColumn = 0) {
  const { nodes } = schema;
  const width = Math.max(table ? columnCount(table) : 0, startColumn + rows[0].length);
  const height = Math.max(table?.childCount ?? 0, startRow + rows.length);
  if (height * width > 10000) return null;
  return nodes.table.createChecked(table?.attrs, Array.from({ length: height }, (_, r) => {
    const row = table?.maybeChild(r);
    const cells = Array.from({ length: width }, (_, c) => {
      const cell = row?.maybeChild(c);
      const value = rows[r - startRow]?.[c - startColumn];
      if (cell && value === undefined) return cell;
      const body: ProseNode[] = [];
      for (const [i, line] of (value ?? "").split("\n").entries()) {
        if (i) body.push(nodes.hardbreak.create());
        if (line) body.push(schema.text(line));
      }
      const attrs = cell?.attrs ?? table?.firstChild?.maybeChild(c)?.attrs;
      return (r ? nodes.table_cell : nodes.table_header).createChecked(attrs, nodes.paragraph.create(null, body));
    });
    return (r ? nodes.table_row : nodes.table_header_row).createChecked(row?.attrs, cells);
  }));
}

export function pasteSpreadsheet(view: EditorView, text: string, insert: (view: EditorView, slice: Slice) => void) {
  const { state } = view;
  const cell = locateCell(state.doc, state.selection.from);
  const rows = spreadsheetRows(text, !!cell);
  if (!rows || !state.schema.nodes.table) return false;
  const next = grid(state.schema, rows, cell?.table, cell?.row, cell?.column);
  if (!next) return false;
  if (!cell) insert(view, new Slice(Fragment.from(next), 0, 0));
  else {
    const tr = closeHistory(state.tr).replaceWith(cell.tablePos, cell.tablePos + cell.table.nodeSize, next);
    let pos = cell.tablePos + 2;
    for (let i = 0; i < cell.row; i++) pos += next.child(i).nodeSize;
    for (let i = 0; i < cell.column; i++) pos += next.child(cell.row).child(i).nodeSize;
    tr.setSelection(TextSelection.create(tr.doc, pos + 2));
    view.dispatch(tr.setMeta("uiEvent", "paste").scrollIntoView());
  }
  return true;
}
