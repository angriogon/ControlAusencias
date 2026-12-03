import { expect, test } from '@playwright/test';
import { copiado, entrar, esperarCalendario, registrarCopias } from './helpers';

const secciones = (page: import('@playwright/test').Page) => page.getByRole('navigation', { name: 'Secciones' });

test('Enviar guardias: solo TS/TF, copiar como tabla y exportar a Excel', async ({ page }) => {
  await registrarCopias(page);
  await entrar(page);
  await esperarCalendario(page);
  await page.getByRole('button', { name: /Enviar/ }).click();
  const dlg = page.getByRole('dialog', { name: /Enviar/ });
  await expect(dlg.getByRole('button', { name: /Guardias/ })).toHaveClass(/on/);
  await dlg.getByRole('button', { name: 'Mes' }).click();
  // Buscar un mes con guardias en los datos de ejemplo
  for (let i = 0; i < 12 && (await dlg.locator('tbody tr').count()) === 0; i++) await dlg.getByRole('button', { name: 'Anterior' }).click();
  await expect(dlg.locator('tbody tr').first()).toBeVisible();
  const claves = await dlg.locator('tbody tr td:nth-child(2)').allInnerTexts();
  expect(claves.every((c) => /^T[SF] ·/.test(c))).toBe(true);
  await dlg.getByRole('button', { name: /Copiar/ }).click();
  await expect(page.locator('.toast', { hasText: 'Copiado' })).toBeVisible();
  expect(await copiado(page)).toMatch(/^Guardias \(TS\/TF\)/);
  const descarga = page.waitForEvent('download');
  await dlg.getByRole('button', { name: /Excel/ }).click();
  expect((await descarga).suggestedFilename()).toMatch(/^Guardias .*\.xlsx$/);
});

test('Enviar vacaciones: solo V agrupadas por persona y sin teléfono', async ({ page }) => {
  await entrar(page);
  await esperarCalendario(page);
  await page.getByRole('button', { name: /Enviar/ }).click();
  const dlg = page.getByRole('dialog', { name: /Enviar/ });
  await dlg.getByRole('button', { name: /Vacaciones/ }).click();
  for (let i = 0; i < 12 && (await dlg.locator('tbody tr').count()) === 0; i++) await dlg.getByRole('button', { name: 'Anterior' }).click();
  await expect(dlg.locator('thead th')).toHaveText(['Técnico', 'Zona', 'Vacaciones (V)', 'Días']);
});

test('Vacaciones por año: ajustar días en modo admin, guardar y verlo en la ficha', async ({ page }) => {
  await entrar(page);
  await esperarCalendario(page);
  await secciones(page).getByRole('button', { name: /Operativa/ }).click();
  await page.getByRole('navigation', { name: 'Operativa' }).getByRole('button', { name: /Vacaciones/ }).click();
  const year = new Date().getFullYear();
  const input = page.getByLabel(new RegExp(`^Días ${year} de `)).first();
  const nombre = (await input.getAttribute('aria-label'))!.replace(`Días ${year} de `, '');
  await input.fill('30');
  await page.getByRole('button', { name: 'Guardar cambios' }).click();
  await expect(page.getByText('Vacaciones guardadas')).toBeVisible();
  await expect(input).toHaveValue('30');
  await expect(input).toHaveClass(/src-persona/);
  // La ficha de esa persona usa los 30 días
  await secciones(page).getByRole('button', { name: /Calendario/ }).click();
  await page.getByRole('button', { name: `Ficha de ${nombre}` }).click();
  await expect(page.getByRole('dialog').getByText(/de 30 usadas/)).toBeVisible();
});

test('Preparar el año siguiente con los días de RRHH', async ({ page }) => {
  await entrar(page);
  await esperarCalendario(page);
  await secciones(page).getByRole('button', { name: /Operativa/ }).click();
  await page.getByRole('navigation', { name: 'Operativa' }).getByRole('button', { name: /Vacaciones/ }).click();
  const next = new Date().getFullYear() + 1;
  await page.getByRole('button', { name: new RegExp(`Preparar ${next}`) }).click();
  const dlg = page.getByRole('dialog');
  await dlg.getByRole('spinbutton').fill('23');
  await dlg.getByRole('button', { name: `Preparar ${next}` }).click();
  await expect(page.locator('.vacations .year')).toHaveText(String(next));
  await expect(page.getByLabel(new RegExp(`^Días ${next} de `)).first()).toHaveValue('23');
});
