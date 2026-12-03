import type { ExtractTable } from './extract';

/** Exporta la tabla de «Enviar» (guardias o vacaciones) a un Excel sencillo. ExcelJS se carga solo aquí. */
export async function exportExtract(t: ExtractTable, fileName: string) {
  const { default: ExcelJS } = await import('exceljs');
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Control de Ausencias';
  const ws = wb.addWorksheet('Datos', { views: [{ state: 'frozen', ySplit: 3 }] });
  ws.getCell('A1').value = t.title;
  ws.getCell('A1').font = { bold: true, size: 13 };
  const head = ws.getRow(3);
  t.headers.forEach((h, i) => {
    const c = head.getCell(i + 1);
    c.value = h;
    c.font = { bold: true };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDCE6F1' } };
  });
  t.rows.forEach((r) => {
    const row = ws.addRow(r);
    row.alignment = { vertical: 'top', wrapText: true };
  });
  t.headers.forEach((h, i) => {
    const longest = Math.max(h.length, ...t.rows.map((r) => Math.max(...(r[i] ?? '').split('\n').map((l) => l.length))));
    ws.getColumn(i + 1).width = Math.min(60, Math.max(10, longest + 2));
  });
  const buf = await wb.xlsx.writeBuffer();
  const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = fileName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
