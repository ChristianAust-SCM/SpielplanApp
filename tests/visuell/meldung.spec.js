// ============================================================================
// Mannschaftsmeldung & Q-TTR – echte Browseransichten gegen lokales Staging
// Aufruf: scripts/staging.sh meldung
// Daten: VOLLSTÄNDIG SYNTHETISCH. Die Q-TTR-Liste wird im Browser als PDF im
// Aufbau der click-TT-Liste erzeugt (Spaltenlage wie das Original, Namen erfunden).
// ============================================================================
const { test, expect } = require('@playwright/test');
const OUT = process.env.ANSICHT_AUSGABE || '/work/tests/visuell/bilder';
const M1 = '00000000-0000-4000-c000-000000000001';

test.describe.configure({ mode: 'serial' });

// Name, Jahrgang, Geschlecht, Q-TTR (Text wie in click-TT), Spielberechtigung
const LISTE = [
  ['Albrecht, Anton', 1988, 'm', '1821', 'SBEM'],     ['Brandt, Bernd', 1979, 'm', '1794', 'SBEM'],
  ['Sommer, Sven', 1987, 'm', '1772', 'SBEM'],        ['Conrad, Clara', 1995, 'w', '1768', 'SBEM'],
  ['Seidel, Stefan', 1983, 'm', '1749', 'SBEM'],      ['Dietz, Daniel', 1990, 'm', '1741', 'SBEM'],
  ['Engel, Erik', 1985, 'm', '1716', 'SBEM'],         ['Fuchs, Felix', 1992, 'm', '1693', 'SBEM'],
  ['Graf, Georg', 1975, 'm', '1652', 'SBEM'],         ['Hahn, Hannes', 1981, 'm', '1628', 'SBEM'],
  ['Imhof, Ines', 1998, 'w', '1604', 'SBEM'],         ['Jung, Jakob', 1970, 'm', '1583', 'SBEM'],
  ['Roth, Rita', 1972, 'w', '1555', 'SBEM'],          ['Keller, Karl', 1966, 'm', '1497', 'SBEM'],
  ['Lang, Lukas', 1993, 'm', '1476', 'SBEM'],         ['Maier, Moritz', 1989, 'm', '1454', 'SBEM'],
  ['Nowak, Nina', 2001, 'w', '1412*', 'SBEM'],        ['Ott, Oskar', 1960, 'm', '1388', 'SBEM'],
  ['Peters, Paul', 2010, 'm', '1366', 'SBNM, SBEM'],  ['Thiel, Tom', 1958, 'm', '1320', '-'],
  ['Ulrich, Uwe', 1964, 'm', '1290', '-'],            ['Vogt, Vera', 2012, 'w', '1105', 'SBNM'],
  ['Quast, Quirin', 1994, 'm', '-', 'SBEM']
];

async function schutz(context) {
  await context.route(/supabase\.co|christianaust\.eu|fonts\.googleapis|fonts\.gstatic/, (r) => r.abort());
}
async function anmelden(browser, email) {
  const context = await browser.newContext({ viewport: { width: 1600, height: 1000 } });
  await schutz(context);
  const page = await context.newPage();
  page.on('dialog', (d) => d.accept());
  await page.goto('/login.html');
  await page.fill('#email', email); await page.fill('#passwort', 'staging-lokal-1');
  await page.click('#btn-login'); await page.waitForURL(/index\.html/);
  await page.goto('/meldung.html');
  await expect(page.locator('#inhalt .loading-dot')).toHaveCount(0, { timeout: 15000 });
  await page.evaluate(() => document.fonts.ready);
  return { context, page };
}
async function aufnehmen(page, name) {
  await page.fill('#pool-suche', name.split(',')[0]);
  await page.locator('.pool-zeile', { hasText: name }).locator('[data-aktion="hinzufuegen"]').click();
}
async function positionen(page) {
  return page.locator('.auf-zeile').evaluateAll((z) => z.map((e) => e.querySelector('.pos').textContent + ' ' + e.querySelector('.sp-name').textContent));
}
async function syntheticPdf(page, liste) {
  return page.evaluate(async (liste) => {
    await ladePDFLibs();                                    // jsPDF aus export.js (SRI)
    const doc = new window.jspdf.jsPDF({ unit: 'pt', format: 'a4' });
    const H = doc.internal.pageSize.getHeight();
    const t = (s, x, y) => doc.text(String(s), x, H - y);    // y wie in pdf.js (von unten)
    doc.setFontSize(8);
    t('Q-TTR-Liste (synthetische Testdaten)', 43, 800);
    t('TTC Synthetik 1990 (99999)', 43, 785);
    t('Q-TTR', 43, 677); t('Q-TTR', 388, 677); t('Q-TTR', 448, 677);
    t('Name, Vorname', 102, 671); t('Spielberechtigung', 264, 671);
    t('11.12.26', 43, 666); t('11.08.26', 388, 666); t('11.04.26', 448, 666);
    liste.forEach((r, i) => {
      const y = 650 - i * 14;
      t(r[3], 43, y); t(r[0] + ' (' + r[1] + '/' + r[2] + ')', 102, y); t(r[4], 264, y);
      const alt = r[3] === '-' ? '-' : String(parseInt(r[3], 10) - 7);
      t(alt, 388, y); t(alt, 448, y);
    });
    t('* = Q-TTR-Wert nicht vergleichbar', 43, 60);
    const b = new Uint8Array(doc.output('arraybuffer'));
    let s = ''; for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i]);
    return btoa(s);
  }, liste);
}

test('1 · Spielerpool nach PDF-Import (Admin)', async ({ browser }) => {
  const { context, page } = await anmelden(browser, 'admin@test.invalid');
  await expect(page.locator('#inhalt')).toContainText('noch keine Q-TTR-Liste übernommen');
  const pdf = Buffer.from(await syntheticPdf(page, LISTE), 'base64');
  await page.locator('#inhalt [data-aktion="import"]').click();
  await page.setInputFiles('#imp-datei', { name: 'qttr-liste-synthetisch.pdf', mimeType: 'application/pdf', buffer: pdf });
  await expect(page.locator('.imp-kachel').first()).toContainText('20', { timeout: 20000 });
  const kacheln = await page.locator('.imp-kachel b').allTextContents();
  expect(kacheln).toEqual(['20', '3', '1', '1', '1']);          // SBEM, ohne SBEM, *, ohne Wert, SBNM
  await expect(page.locator('#imp-vorschau')).toContainText('Serverprüfung: 20 neu');
  await expect(page.locator('#imp-vorschau .befund', { hasText: 'Sonderfall' })).toHaveCount(3);
  await expect(page.locator('#imp-vorschau')).toContainText('Es wird keine Nachwuchs-Toleranz angewendet');
  await expect(page.locator('#imp-vorschau')).not.toContainText('Thiel, Tom');
  await expect(page.locator('#imp-speichern')).toHaveText('20 Spieler übernehmen');
  await page.screenshot({ path: OUT + '/meldung-0-importvorschau.png' });
  await page.click('#imp-speichern');
  await expect(page.locator('.sp-modal')).toHaveCount(0);
  await expect(page.locator('.kz').first()).toContainText('20');
  await page.locator(`#reiter [data-mid="${M1}"]`).click();
  await expect(page.locator('.pool-zeile')).toHaveCount(20);
  const pool = page.locator('.pool');
  await expect(pool).toContainText('nicht vergleichbar');
  await expect(pool).toContainText('ohne Q-TTR');
  await expect(pool).toContainText('SBNM · Sonderfall');
  await expect(pool).not.toContainText('Vogt, Vera');
  await expect(page.locator('.befunde .befund')).toHaveText(['Noch keine Aufstellung. Regelprüfung ausstehend.']);
  await expect(page.locator('.befunde .bf-ok')).toHaveCount(0);
  await page.screenshot({ path: OUT + '/meldung-1-spielerpool.png', fullPage: true });
  await context.close();
});

test('2 · Mannschaftsaufstellung mit Positionen (MF 1. Mannschaft)', async ({ browser }) => {
  const { context, page } = await anmelden(browser, 'mf1@test.invalid');
  await expect(page.locator('#reiter [data-mid="gesamt"]')).toHaveCount(0);
  await expect(page.locator('[data-aktion="import"]')).toHaveCount(0);
  await expect(page.locator(`#reiter .tab.active[data-mid="${M1}"]`)).toHaveCount(1);
  // fremde Mannschaft: nur lesen
  await page.locator('#reiter .tab', { hasText: '2. Mannschaft' }).click();
  await expect(page.locator('[data-aktion="hinzufuegen"]')).toHaveCount(0);
  await page.locator(`#reiter [data-mid="${M1}"]`).click();
  // bewusst falsche Reihenfolge, dann umsortieren
  await aufnehmen(page, 'Brandt, Bernd');
  await aufnehmen(page, 'Albrecht, Anton');
  await page.locator('.auf-zeile', { hasText: 'Albrecht, Anton' }).locator('[data-aktion="hoch"]').click();
  // Ziehen aus dem Pool in die Aufstellung
  await page.fill('#pool-suche', 'Conrad');
  const ziel = page.locator('#aufstellung'); const box = await ziel.boundingBox();
  await page.locator('.pool-zeile', { hasText: 'Conrad, Clara' }).dragTo(ziel, { targetPosition: { x: 30, y: box.height - 4 } });
  for (const n of ['Dietz, Daniel', 'Engel, Erik', 'Fuchs, Felix']) await aufnehmen(page, n);
  await page.fill('#pool-suche', '');
  expect(await positionen(page)).toEqual(['1.1 Albrecht, Anton', '1.2 Brandt, Bernd', '1.3 Conrad, Clara',
    '1.4 Dietz, Daniel', '1.5 Engel, Erik', '1.6 Fuchs, Felix']);
  await expect(page.locator('.ungespeichert')).toBeVisible();
  await page.locator('[data-aktion="speichern"]').click();
  await expect(page.locator('.ungespeichert')).toHaveCount(0);
  await expect(page.locator('#inhalt .status-chip')).toHaveText('In Bearbeitung');
  await page.locator('[data-status="eingereicht"]').click();
  await expect(page.locator('#inhalt .status-chip')).toHaveText('Eingereicht');
  await expect(page.locator('[data-status="freigegeben"]')).toHaveCount(0);     // Freigabe nur Admin
  await expect(page.locator('.befunde .bf-ok')).toHaveText('Keine Auffälligkeiten festgestellt.WO H 2.2–2.4');
  expect(await positionen(page)).toHaveLength(6);
  await page.screenshot({ path: OUT + '/meldung-2-aufstellung.png', fullPage: true });
  await context.close();
});

test('3 · Gesamtprüfung einschließlich Sperrvermerk (Admin)', async ({ browser }) => {
  const { context, page } = await anmelden(browser, 'admin@test.invalid');
  await expect(page.locator('#reiter .tab-gesamt.active')).toHaveCount(1);
  await page.locator(`[data-status="freigegeben"][data-mid="${M1}"]`).click();
  await expect(page.locator('.gesamt .panel').first()).toContainText('Intern freigegeben');

  await page.locator('#reiter .tab', { hasText: '2. Mannschaft' }).click();
  for (const n of ['Sommer, Sven', 'Seidel, Stefan', 'Graf, Georg', 'Hahn, Hannes', 'Imhof, Ines', 'Jung, Jakob']) await aufnehmen(page, n);
  await page.locator('[data-aktion="speichern"]').click();
  await expect(page.locator('.ungespeichert')).toHaveCount(0);
  // bisherige Mannschaft für einen Sperrvermerk-Kandidaten ergänzen (nur Admin)
  await page.locator('.auf-zeile', { hasText: 'Sommer, Sven' }).locator('[data-aktion="angaben"]').click();
  await page.selectOption('#ang-vorrunde', { label: '2. Mannschaft' });
  await page.click('#ang-speichern');
  await expect(page.locator('.sp-modal')).toHaveCount(0);

  await page.locator('#reiter .tab', { hasText: '3. Mannschaft' }).click();
  for (const n of ['Keller, Karl', 'Lang, Lukas', 'Maier, Moritz', 'Nowak, Nina']) await aufnehmen(page, n);
  await page.locator('[data-aktion="speichern"]').click();
  await expect(page.locator('.ungespeichert')).toHaveCount(0);

  await page.locator('#reiter [data-mid="gesamt"]').click();
  const inh = page.locator('#inhalt');
  await expect(page.locator('.gesamt .panel')).toHaveCount(3);
  await expect(inh).toContainText('2.1Sperrvermerk prüfen: Sommer, Sven (1772) ist 79 Punkte stärker');
  await expect(inh).toContainText('Voraussetzung kann erfüllt sein');
  await expect(inh).toContainText('Bisherige Mannschaft unbekannt');
  await expect(inh).toContainText('Q-TTR-Wert 1412* nicht vergleichbar');
  await expect(page.locator('.sv-zeile')).toHaveCount(2);
  await expect(page.locator('.sv-zeile', { hasText: 'Sommer, Sven' })).toContainText('Voraussetzung möglich');
  await expect(page.locator('.sv-zeile', { hasText: 'Seidel, Stefan' })).toContainText('Angabe fehlt');
  await expect(inh).toContainText('genehmigt nichts');
  await expect(page.locator('.befunde .bf-ok')).toHaveCount(0);            // offene Prüfhinweise → kein Grün
  await expect(page.locator('.gesamt .ampel-punkt.gruen')).toHaveCount(1);
  await expect(page.locator('.gesamt .ampel-punkt.orange')).toHaveCount(2);
  await expect(page.locator('.kz').nth(1)).toContainText('16');
  await page.screenshot({ path: OUT + '/meldung-3-gesamtpruefung.png', fullPage: true });

  // Exporte laufen ohne Fehler (Download wird ausgelöst)
  const [dl] = await Promise.all([page.waitForEvent('download'), page.locator('[data-aktion="export-xlsx"]').click()]);
  expect(dl.suggestedFilename()).toMatch(/Mannschaftsmeldung_Rueckrunde_2026-27\.xlsx$/);
  const [dl2] = await Promise.all([page.waitForEvent('download'), page.locator('[data-aktion="export-pdf"]').click()]);
  expect(dl2.suggestedFilename()).toMatch(/\.pdf$/);
  await context.close();
});
