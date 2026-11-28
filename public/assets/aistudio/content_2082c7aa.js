/**
 * WA GROUP EXTRACTOR — Content Script Autossuficiente (Shadow DOM + WhatsApp Web)
 *
 * Arquitetura robusta sem dependência de iframe cross-origin nem postMessage:
 * - Renderiza o botão flutuante e o painel lateral diretamente em Shadow DOM isolado.
 * - Todos os botões executam localmente em 0ms com feedback imediato.
 * - Lê exclusivamente dados visíveis e autorizados na interface do WhatsApp Web.
 * - Normaliza (+55DDNUMERO), deduplica entre grupos e exporta TXT, XLSX e CSV localmente.
 */

(() => {
  // Remove instância anterior caso o script seja reinjetado após atualização da extensão
  const prevBtn = document.getElementById('wa-ge-host-root');
  if (prevBtn) {
    prevBtn.remove();
  }

  // =========================================================================
  // 1. MOTOR DE NORMALIZAÇÃO (+55DDNUMERO) & DEDUPLICAÇÃO
  // =========================================================================

  const VALID_BR_DDDS = new Set([
    '11', '12', '13', '14', '15', '16', '17', '18', '19',
    '21', '22', '24', '27', '28',
    '31', '32', '33', '34', '35', '37', '38',
    '41', '42', '43', '44', '45', '46', '47', '48', '49',
    '51', '53', '54', '55',
    '61', '62', '63', '64', '65', '66', '67', '68', '69',
    '71', '73', '74', '75', '77', '79',
    '81', '82', '83', '84', '85', '86', '87', '88', '89',
    '91', '92', '93', '94', '95', '96', '97', '98', '99'
  ]);

  function sanitizeRawPhone(rawInput) {
    const str = String(rawInput ?? '')
      .replace(/[\u200e\u200f\u202a-\u202e\u00a0]/g, '')
      .trim();
    const hasPlus = str.startsWith('+');
    const digitsOnly = str.replace(/\D/g, '');
    const hasDoubleZero = !hasPlus && digitsOnly.startsWith('00') && digitsOnly.length > 10;
    return {
      cleaned: str,
      digits: hasDoubleZero ? digitsOnly.slice(2) : digitsOnly,
      hasPlus: hasPlus || hasDoubleZero
    };
  }

  function isRepeatedSequence(digits) {
    return /^(\d)\1+$/.test(digits);
  }

  function normalizePhoneNumber(rawInput) {
    const raw = String(rawInput ?? '').trim();
    if (!raw) {
      return { raw, normalized: '', status: 'invalid', statusLabel: 'Inválido', reason: 'Número vazio', isBrazilian: false, isInternational: false };
    }

    const { digits, hasPlus } = sanitizeRawPhone(raw);

    if (!digits || digits.length < 8) {
      return { raw, normalized: raw, status: 'invalid', statusLabel: 'Inválido', reason: 'Número incompleto (menos de 8 dígitos)', isBrazilian: false, isInternational: false };
    }
    if (digits.length > 15) {
      return { raw, normalized: raw, status: 'invalid', statusLabel: 'Inválido', reason: 'Excede o limite E.164 (15 dígitos)', isBrazilian: false, isInternational: false };
    }
    if (isRepeatedSequence(digits)) {
      return { raw, normalized: raw, status: 'invalid', statusLabel: 'Inválido', reason: 'Sequência repetida inválida', isBrazilian: false, isInternational: false };
    }

    // DDI +55 explícito ou iniciado com 55 (12 ou 13 dígitos)
    if ((hasPlus && digits.startsWith('55')) || (!hasPlus && digits.startsWith('55') && (digits.length === 12 || digits.length === 13))) {
      const national = digits.slice(2);
      if (national.length < 10 || national.length > 11) {
        return { raw, normalized: `+${digits}`, status: 'invalid', statusLabel: 'Inválido', reason: 'Número +55 com dígitos incompatíveis', isBrazilian: true, isInternational: false };
      }
      const ddd = national.slice(0, 2);
      const subscriber = national.slice(2);
      if (!VALID_BR_DDDS.has(ddd)) {
        return { raw, normalized: `+55${national}`, status: 'invalid', statusLabel: 'Inválido', reason: `DDD brasileiro inválido (${ddd})`, isBrazilian: true, isInternational: false };
      }
      if (isRepeatedSequence(subscriber)) {
        return { raw, normalized: `+55${national}`, status: 'invalid', statusLabel: 'Inválido', reason: 'Dígitos repetidos inválidos', isBrazilian: true, isInternational: false };
      }
      if (national.length === 11) {
        if (subscriber.startsWith('9') && /^[6-9]/.test(subscriber[1])) {
          return { raw, normalized: `+55${national}`, status: 'valid', statusLabel: 'Válido', reason: 'Celular brasileiro padronizado (+55DDNUMERO)', isBrazilian: true, isInternational: false };
        }
        return { raw, normalized: `+55${national}`, status: 'review', statusLabel: 'Revisão', reason: 'Formato móvel fora do padrão 9[6-9]XXXXXXX', isBrazilian: true, isInternational: false };
      }
      if (/^[2-5]/.test(subscriber)) {
        return { raw, normalized: `+55${national}`, status: 'valid', statusLabel: 'Válido', reason: 'Telefone fixo brasileiro padronizado', isBrazilian: true, isInternational: false };
      }
      return { raw, normalized: `+55${national}`, status: 'review', statusLabel: 'Revisão', reason: 'Número BR de 10 dígitos sem 9º dígito (não completado)', isBrazilian: true, isInternational: false };
    }

    // Internacional com + ou 00
    if (hasPlus && !digits.startsWith('55')) {
      return { raw, normalized: `+${digits}`, status: 'valid', statusLabel: 'Válido (Int.)', reason: 'Número internacional E.164 preservado', isBrazilian: false, isInternational: true };
    }

    // Nacional sem +55 (com eventual tronco 0)
    let localDigits = digits;
    if (!hasPlus && localDigits.startsWith('0') && (localDigits.length === 11 || localDigits.length === 12)) {
      const candidate = localDigits.slice(1);
      if (VALID_BR_DDDS.has(candidate.slice(0, 2))) {
        localDigits = candidate;
      }
    }

    if (localDigits.length === 11) {
      const ddd = localDigits.slice(0, 2);
      const subscriber = localDigits.slice(2);
      if (VALID_BR_DDDS.has(ddd)) {
        if (subscriber.startsWith('9') && /^[6-9]/.test(subscriber[1])) {
          return { raw, normalized: `+55${localDigits}`, status: 'valid', statusLabel: 'Válido', reason: 'DDI +55 aplicado sobre DDD válido', isBrazilian: true, isInternational: false };
        }
        return { raw, normalized: `+55${localDigits}`, status: 'review', statusLabel: 'Revisão', reason: 'DDD válido, verificar padrão do assinante', isBrazilian: true, isInternational: false };
      }
    }

    if (localDigits.length === 10) {
      const ddd = localDigits.slice(0, 2);
      const subscriber = localDigits.slice(2);
      if (VALID_BR_DDDS.has(ddd)) {
        if (/^[2-5]/.test(subscriber)) {
          return { raw, normalized: `+55${localDigits}`, status: 'valid', statusLabel: 'Válido', reason: 'Telefone fixo nacional padronizado', isBrazilian: true, isInternational: false };
        }
        return { raw, normalized: `+55${localDigits}`, status: 'review', statusLabel: 'Revisão', reason: '10 dígitos com DDD válido sem 9º dígito', isBrazilian: true, isInternational: false };
      }
    }

    if (localDigits.length === 8 || localDigits.length === 9) {
      return { raw, normalized: raw, status: 'invalid', statusLabel: 'Inválido', reason: 'Número sem DDD — não inferido automaticamente', isBrazilian: false, isInternational: false };
    }

    return { raw, normalized: hasPlus ? `+${digits}` : raw, status: 'review', statusLabel: 'Revisão', reason: 'Formato requer conferência manual', isBrazilian: false, isInternational: false };
  }

  function processAndDeduplicate(rawRecords) {
    const records = Array.isArray(rawRecords) ? rawRecords : [];
    const allProcessedRecords = [];
    const byKey = new Map();
    let totalValid = 0;
    let totalInvalid = 0;
    let totalReview = 0;

    records.forEach((item, index) => {
      const rawPhone = String(item.phone ?? '').trim();
      const displayName = String(item.name ?? '').trim();
      const groupName = String(item.groupName ?? 'Grupo sem nome').trim();
      const groupId = String(item.groupId ?? groupName).trim();

      if (!rawPhone) {
        if (!displayName) return;
        const hiddenKey = `HIDDEN::${displayName.toLowerCase()}`;
        totalReview += 1;

        const hiddenEntry = {
          id: item.id || `rec_${index}_${hiddenKey}`,
          dedupKey: hiddenKey,
          rawPhone: '',
          phone: 'Número não exibido (WA)',
          displayName,
          groupId,
          groupName,
          status: 'review',
          statusLabel: 'Oculto / Salvo',
          reason: 'WhatsApp oculta o telefone na lista (contato salvo ou privacidade do grupo)',
          hasPhone: false
        };
        allProcessedRecords.push(hiddenEntry);

        if (!byKey.has(hiddenKey)) {
          byKey.set(hiddenKey, {
            id: `uniq_${hiddenKey}`,
            dedupKey: hiddenKey,
            phone: hiddenEntry.phone,
            displayName: hiddenEntry.displayName,
            originGroups: [groupName],
            occurrences: 1,
            duplicateCount: 0,
            isDuplicate: false,
            status: 'review',
            statusLabel: hiddenEntry.statusLabel,
            reason: hiddenEntry.reason,
            hasPhone: false,
            selected: false
          });
        } else {
          const existing = byKey.get(hiddenKey);
          existing.occurrences += 1;
          existing.duplicateCount += 1;
          existing.isDuplicate = true;
          if (!existing.originGroups.includes(groupName)) {
            existing.originGroups.push(groupName);
          }
        }
        return;
      }

      const norm = normalizePhoneNumber(rawPhone);
      const dedupKey = norm.status !== 'invalid' && norm.normalized ? norm.normalized : `RAW::${rawPhone || index}`;

      if (norm.status === 'valid') totalValid += 1;
      else if (norm.status === 'review') totalReview += 1;
      else totalInvalid += 1;

      const entry = {
        id: item.id || `rec_${index}_${dedupKey}`,
        dedupKey,
        rawPhone,
        phone: norm.normalized || rawPhone,
        displayName: displayName || 'Não informado',
        groupId,
        groupName,
        status: norm.status,
        statusLabel: norm.statusLabel,
        reason: norm.reason,
        hasPhone: true
      };

      allProcessedRecords.push(entry);

      if (!byKey.has(dedupKey)) {
        byKey.set(dedupKey, {
          id: `uniq_${dedupKey}`,
          dedupKey,
          phone: entry.phone,
          displayName: entry.displayName,
          originGroups: [groupName],
          occurrences: 1,
          duplicateCount: 0,
          isDuplicate: false,
          status: entry.status,
          statusLabel: entry.statusLabel,
          reason: entry.reason,
          hasPhone: true,
          selected: entry.status !== 'invalid'
        });
      } else {
        const existing = byKey.get(dedupKey);
        existing.occurrences += 1;
        existing.duplicateCount += 1;
        existing.isDuplicate = true;
        if (!existing.originGroups.includes(groupName)) {
          existing.originGroups.push(groupName);
        }
        if ((existing.displayName === 'Não informado' || !existing.displayName) && displayName) {
          existing.displayName = displayName;
        }
      }
    });

    const uniqueRecords = Array.from(byKey.values());
    return {
      uniqueRecords,
      allProcessedRecords,
      stats: {
        totalProcessed: allProcessedRecords.length,
        totalValid,
        totalUnique: uniqueRecords.length,
        totalDuplicates: Math.max(0, allProcessedRecords.length - uniqueRecords.length),
        totalInvalid,
        totalReview
      }
    };
  }

  // =========================================================================
  // 2. EXPORTAÇÃO LOCAL (TXT, CSV UTF-8 BOM, XLSX OOXML PURO)
  // =========================================================================

  function triggerDownload(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      a.remove();
      URL.revokeObjectURL(url);
    }, 500);
  }

  function sanitizeFilePart(name) {
    return (
      String(name || 'grupo')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-zA-Z0-9_-]+/g, '_')
        .replace(/^_+|_+$/g, '')
        .toLowerCase()
        .slice(0, 32) || 'grupo'
    );
  }

  function exportTxt(uniqueRecords, allRecords, mode, groupFilter) {
    const onlyValid = mode === 'valid' || mode === 'unique';
    const stamp = new Date().toISOString().slice(0, 10);

    if (mode === 'by_group') {
      const selectedKeys = new Set(uniqueRecords.filter((r) => r.selected && r.hasPhone !== false).map((r) => r.dedupKey));
      const groupNames = Array.from(new Set(uniqueRecords.flatMap((r) => r.originGroups)));
      let filesCount = 0;
      groupNames.forEach((gName) => {
        const seen = new Set();
        const lines = [];
        allRecords.forEach((rec) => {
          if (rec.groupName !== gName) return;
          if (!selectedKeys.has(rec.dedupKey)) return;
          if (rec.status !== 'valid' || rec.hasPhone === false) return;
          if (seen.has(rec.phone)) return;
          seen.add(rec.phone);
          lines.push(rec.phone);
        });
        if (lines.length > 0) {
          triggerDownload(new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' }), `wa_${sanitizeFilePart(gName)}_${stamp}.txt`);
          filesCount += 1;
        }
      });
      return { count: filesCount, filename: `${filesCount} arquivo(s) TXT` };
    }

    let pool = mode === 'valid'
      ? uniqueRecords.filter((r) => r.status === 'valid' && r.hasPhone !== false)
      : uniqueRecords.filter((r) => r.selected && r.hasPhone !== false);
    if (groupFilter && groupFilter !== 'ALL') {
      pool = pool.filter((r) => r.originGroups.includes(groupFilter));
    }
    if (onlyValid) {
      pool = pool.filter((r) => r.status === 'valid');
    }

    const emitted = new Set();
    const lines = [];
    pool.forEach((r) => {
      if (!r.phone || emitted.has(r.phone)) return;
      emitted.add(r.phone);
      lines.push(r.phone);
    });

    const filename = `wa_group_extractor_${stamp}.txt`;
    triggerDownload(new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' }), filename);
    return { count: lines.length, filename };
  }

  function exportCsv(records, detailLevel) {
    const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const rows = [];
    if (detailLevel === 'simple') {
      rows.push(esc('Telefone'));
      records.forEach((r) => rows.push(esc(r.phone)));
    } else {
      rows.push(['Telefone', 'Nome Exibido', 'Grupo de Origem', 'Status', 'Ocorrências'].map(esc).join(';'));
      records.forEach((r) => {
        rows.push([r.phone, r.displayName || 'Não informado', (r.originGroups || []).join(' | '), r.statusLabel, String(r.occurrences ?? 1)].map(esc).join(';'));
      });
    }
    const stamp = new Date().toISOString().slice(0, 10);
    const filename = `wa_group_extractor_${detailLevel === 'detailed' ? 'detalhado' : 'simples'}_${stamp}.csv`;
    triggerDownload(new Blob(['\uFEFF' + rows.join('\r\n')], { type: 'text/csv;charset=utf-8;' }), filename);
    return { count: records.length, filename };
  }

  // Gerador XLSX OOXML puro
  const textEnc = new TextEncoder();
  const CRC_TABLE = (() => {
    const t = new Uint32Array(256);
    for (let i = 0; i < 256; i += 1) {
      let c = i;
      for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      t[i] = c >>> 0;
    }
    return t;
  })();

  function crc32(bytes) {
    let crc = 0xffffffff;
    for (let i = 0; i < bytes.length; i += 1) crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
    return (crc ^ 0xffffffff) >>> 0;
  }

  function exportXlsx(records, detailLevel) {
    const escXml = (v) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
    const colLetter = (i) => {
      let n = i + 1;
      let res = '';
      while (n > 0) {
        const rem = (n - 1) % 26;
        res = String.fromCharCode(65 + rem) + res;
        n = Math.floor((n - 1) / 26);
      }
      return res;
    };

    const rows = [];
    if (detailLevel === 'simple') {
      rows.push(['Telefone']);
      records.forEach((r) => rows.push([r.phone]));
    } else {
      rows.push(['Telefone', 'Nome Exibido', 'Grupo de Origem', 'Status', 'Ocorrências']);
      records.forEach((r) => rows.push([r.phone, r.displayName || 'Não informado', (r.originGroups || []).join(' | '), r.statusLabel, String(r.occurrences ?? 1)]));
    }

    const sheetLines = [
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
      '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">',
      '<cols><col min="1" max="1" width="22" customWidth="1"/><col min="2" max="2" width="28" customWidth="1"/><col min="3" max="3" width="34" customWidth="1"/><col min="4" max="4" width="16" customWidth="1"/><col min="5" max="5" width="14" customWidth="1"/></cols>',
      '<sheetData>'
    ];
    rows.forEach((row, rIdx) => {
      const rn = rIdx + 1;
      const s = rIdx === 0 ? '1' : '2';
      sheetLines.push(`<row r="${rn}">`);
      row.forEach((val, cIdx) => {
        sheetLines.push(`<c r="${colLetter(cIdx)}${rn}" t="inlineStr" s="${s}"><is><t xml:space="preserve">${escXml(val)}</t></is></c>`);
      });
      sheetLines.push('</row>');
    });
    sheetLines.push('</sheetData></worksheet>');

    const styles = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF1E3A8A"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="49" fontId="1" fillId="2" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1"/><xf numFmtId="49" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs></styleSheet>';

    const entries = [
      { name: '[Content_Types].xml', content: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>' },
      { name: '_rels/.rels', content: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>' },
      { name: 'xl/workbook.xml', content: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Contatos" sheetId="1" r:id="rId1"/></sheets></workbook>' },
      { name: 'xl/_rels/workbook.xml.rels', content: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>' },
      { name: 'xl/styles.xml', content: styles },
      { name: 'xl/worksheets/sheet1.xml', content: sheetLines.join('') }
    ];

    const localParts = [];
    const centralParts = [];
    let offset = 0;

    entries.forEach((entry) => {
      const nameBytes = textEnc.encode(entry.name);
      const dataBytes = textEnc.encode(entry.content);
      const crc = crc32(dataBytes);
      const size = dataBytes.length;

      const lh = new Uint8Array(30 + nameBytes.length);
      const lv = new DataView(lh.buffer);
      lv.setUint32(0, 0x04034b50, true);
      lv.setUint16(4, 20, true);
      lv.setUint16(6, 0x0800, true);
      lv.setUint32(14, crc, true);
      lv.setUint32(18, size, true);
      lv.setUint32(22, size, true);
      lv.setUint16(26, nameBytes.length, true);
      lh.set(nameBytes, 30);
      localParts.push(lh, dataBytes);

      const ch = new Uint8Array(46 + nameBytes.length);
      const cv = new DataView(ch.buffer);
      cv.setUint32(0, 0x02014b50, true);
      cv.setUint16(4, 20, true);
      cv.setUint16(6, 20, true);
      cv.setUint16(8, 0x0800, true);
      cv.setUint32(16, crc, true);
      cv.setUint32(20, size, true);
      cv.setUint32(24, size, true);
      cv.setUint16(28, nameBytes.length, true);
      cv.setUint32(42, offset, true);
      ch.set(nameBytes, 46);
      centralParts.push(ch);

      offset += lh.length + size;
    });

    const centralSize = centralParts.reduce((s, p) => s + p.length, 0);
    const eocd = new Uint8Array(22);
    const ev = new DataView(eocd.buffer);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(8, entries.length, true);
    ev.setUint16(10, entries.length, true);
    ev.setUint32(12, centralSize, true);
    ev.setUint32(16, offset, true);

    const blob = new Blob([...localParts, ...centralParts, eocd], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    });
    const stamp = new Date().toISOString().slice(0, 10);
    const filename = `wa_group_extractor_${detailLevel === 'detailed' ? 'detalhado' : 'simples'}_${stamp}.xlsx`;
    triggerDownload(blob, filename);
    return { count: records.length, filename };
  }

  // =========================================================================
  // 3. LEITURA AUTORIZADA DO DOM DO WHATSAPP WEB
  // =========================================================================

  function createStableId(name) {
    let hash = 0;
    const str = String(name || '');
    for (let i = 0; i < str.length; i += 1) {
      hash = (hash * 31 + str.charCodeAt(i)) >>> 0;
    }
    return `grp_${hash.toString(16)}`;
  }

  function cleanInvisibleUnicode(text) {
    return String(text || '').replace(/[\u200e\u200f\u202a-\u202e\u00a0\u202f]/g, ' ').trim();
  }

  function extractAllPhoneCandidates(text) {
    const cleaned = cleanInvisibleUnicode(text);
    const matches = cleaned.match(/(?:\+|00)?\s*\d[\d\s().-]{7,24}\d/g) || [];
    const results = [];
    matches.forEach((raw) => {
      const trimmed = raw.trim();
      if (/^\d{1,2}:\d{2}$/.test(trimmed)) return;
      const digits = trimmed.replace(/\D/g, '');
      if (digits.length >= 8 && digits.length <= 15) {
        results.push(trimmed);
      }
    });
    return Array.from(new Set(results));
  }

  function extractPhoneCandidate(text) {
    return extractAllPhoneCandidates(text)[0] || '';
  }

  function getChatListContainer() {
    return (
      document.getElementById('pane-side') ||
      document.querySelector('[data-testid="chat-list"]') ||
      document.querySelector('[aria-label*="Lista de conversas" i]') ||
      document.querySelector('[aria-label*="Chat list" i]') ||
      document.querySelector('#side [role="grid"]') ||
      document.querySelector('#side [role="list"]')
    );
  }

  function getConnectionStatus() {
    const paneSide = getChatListContainer();
    const qrCanvas = document.querySelector('canvas[aria-label*="QR"], [data-testid="qrcode"]');
    if (paneSide) {
      return { connected: true, state: 'connected', label: 'Conectado ao WhatsApp Web' };
    }
    if (qrCanvas) {
      return { connected: false, state: 'awaiting_login', label: 'Aguardando leitura do QR Code' };
    }
    return { connected: false, state: 'loading', label: 'Carregando sessão do WhatsApp Web' };
  }

  function findWhatsAppFilterButton(pattern) {
    const roots = [];
    const side = document.getElementById('side');
    if (side) roots.push(side);
    const app = document.getElementById('app');
    if (app && !roots.includes(app)) roots.push(app);

    for (const root of roots) {
      const buttons = Array.from(root.querySelectorAll('button, [role="tab"], [role="button"]')).filter((el) => {
        if (el.closest('#wa-ge-host-root') || el.closest('#main') || el.closest('[role="dialog"]')) return false;
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.height === 0 || r.height > 64 || r.left > 600 || r.top > 320) return false;
        return true;
      });
      const match = buttons.find((el) => {
        const txt = cleanInvisibleUnicode(el.textContent || '');
        const aria = cleanInvisibleUnicode(el.getAttribute('aria-label') || '');
        return pattern.test(txt) || (aria && pattern.test(aria));
      });
      if (match) return match;
    }
    return null;
  }

  function isRgbGreenish(colorStr) {
    const m = String(colorStr || '').match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/i);
    if (!m) return false;
    const r = Number.parseInt(m[1], 10);
    const g = Number.parseInt(m[2], 10);
    const b = Number.parseInt(m[3], 10);
    return g > r + 10 && g >= b;
  }

  function isFilterButtonActive(el) {
    if (!el) return false;
    const ariaSel = el.getAttribute('aria-selected') === 'true';
    const ariaPress = el.getAttribute('aria-pressed') === 'true';
    const ariaCheck = el.getAttribute('aria-checked') === 'true';
    const dataActive = el.getAttribute('data-active') === 'true' || el.getAttribute('data-selected') === 'true';
    const cls = typeof el.className === 'string' ? el.className : '';
    const st = window.getComputedStyle(el);
    const bg = st.backgroundColor || '';
    const color = st.color || '';
    if (ariaSel || ariaPress || ariaCheck || dataActive || /\b(active|selected)\b/i.test(cls)) {
      return true;
    }
    if (
      /rgb\(217,\s*253,\s*211\)|rgb\(0,\s*168,\s*132\)|rgb\(16,\s*53,\s*41\)|rgb\(231,\s*252,\s*227\)|rgb\(10,\s*51,\s*44\)|rgb\(21,\s*96,\s*62\)/i.test(
        bg
      ) ||
      isRgbGreenish(bg)
    ) {
      return true;
    }
    if (isRgbGreenish(color)) {
      const sibling = findWhatsAppFilterButton(/^(?:não lidas|nao lidas|unread|favoritos|favorites)(?:\s*\d+)?$/i);
      if (sibling && sibling !== el) {
        const sibBg = window.getComputedStyle(sibling).backgroundColor || '';
        if (bg !== sibBg) return true;
      }
    }
    return false;
  }

  function isWhatsAppGroupsFilterActive() {
    const target = findWhatsAppFilterButton(/^grupos?(?:\s*\d+)?$|^groups?(?:\s*\d+)?$/i);
    return isFilterButtonActive(target);
  }

  function dispatchSimpleClick(el) {
    if (!el) return;
    const r = el.getBoundingClientRect();
    const opts = {
      bubbles: true,
      cancelable: true,
      view: window,
      clientX: r.left + Math.max(2, r.width / 2),
      clientY: r.top + Math.max(2, r.height / 2),
      button: 0,
      buttons: 1
    };
    try {
      if (typeof window.PointerEvent === 'function') {
        el.dispatchEvent(new PointerEvent('pointerdown', { ...opts, pointerType: 'mouse', isPrimary: true }));
      }
    } catch {
      // ignore
    }
    el.dispatchEvent(new MouseEvent('mousedown', opts));
    try {
      if (typeof window.PointerEvent === 'function') {
        el.dispatchEvent(new PointerEvent('pointerup', { ...opts, buttons: 0, pointerType: 'mouse', isPrimary: true }));
      }
    } catch {
      // ignore
    }
    el.dispatchEvent(new MouseEvent('mouseup', { ...opts, buttons: 0 }));
    el.click();
  }

  function clickWhatsAppGroupsTab() {
    const target = findWhatsAppFilterButton(/^grupos?(?:\s*\d+)?$|^groups?(?:\s*\d+)?$/i);
    if (!target) {
      return { ok: false, error: 'Aba "Grupos" não localizada no WhatsApp Web.' };
    }
    dispatchSimpleClick(target);
    return { ok: true, target };
  }

  function clickWhatsAppAllTab() {
    const target = findWhatsAppFilterButton(/^(?:todas|tudo|all)(?:\s*\d+)?$/i);
    if (!target) return false;
    dispatchSimpleClick(target);
    return true;
  }

  function getChatRows(paneSide) {
    if (!paneSide) return [];
    let rows = Array.from(
      paneSide.querySelectorAll('[role="listitem"], [role="row"], [data-testid="cell-frame-container"]')
    );
    if (rows.length === 0) {
      const grid = paneSide.querySelector('[role="grid"], [role="list"]') || paneSide;
      rows = Array.from(grid.querySelectorAll('div[tabindex="-1"], div[aria-selected], div')).filter((el) => {
        const rect = el.getBoundingClientRect();
        return rect.height >= 52 && rect.height <= 115 && rect.width >= 180 && el.querySelector('span[title], span[dir="auto"]');
      });
    }
    const rowSet = new Set(rows);
    return rows.filter((el) => {
      let parent = el.parentElement;
      while (parent && parent !== paneSide) {
        if (rowSet.has(parent)) return false;
        parent = parent.parentElement;
      }
      return true;
    });
  }

  function extractTitleFromRow(row) {
    const selectors = [
      '[data-testid="cell-frame-title"] span[title]',
      'span[title][dir="auto"]',
      'span[title]',
      '[data-testid="cell-frame-title"] span',
      'span[dir="auto"]'
    ];
    for (const sel of selectors) {
      const el = row.querySelector(sel);
      if (!el) continue;
      const txt = cleanInvisibleUnicode(el.getAttribute('title') || el.textContent || '');
      if (txt && !/^\d{1,2}:\d{2}$/.test(txt)) return txt;
    }
    return '';
  }

  function hasSenderPrefixInPreview(row, titleName) {
    const spans = Array.from(row.querySelectorAll('span'));
    const hasExactColonSeparator = spans.some((sp) => {
      const t = cleanInvisibleUnicode(sp.textContent || '');
      if (t !== ':') return false;
      const prevTxt = cleanInvisibleUnicode(sp.previousElementSibling?.textContent || '');
      return prevTxt.length >= 1 && prevTxt.length <= 45 && !/^\d{1,2}:\d{2}$/.test(prevTxt) && !/^https?$/i.test(prevTxt);
    });
    if (hasExactColonSeparator) return true;

    const lines = cleanInvisibleUnicode(row.innerText || '')
      .split('\n')
      .map((l) => l.replace(/https?:\/\/\S+/gi, '').trim())
      .filter((l) => l && l !== titleName && !/^\d{1,2}:\d{2}$/.test(l) && !/^\d+$/.test(l));
    const joined = lines.join('\n');

    if (/(?:^|\n)~\s*\S+/m.test(joined)) return true;
    if (lines.includes(':')) return true;
    if (/(?:^|\n)(?:você|you|[^:\n]{1,35}):\s+\S+/im.test(joined)) return true;
    if (/você entrou|adicionou você|foi adicionado|removeu|saiu do grupo|criou o grupo|criou este grupo|mudou o nome do grupo|mudou a imagem|mudou a descrição|added you|removed|left|joined using|changed the subject/i.test(joined)) {
      return true;
    }
    return false;
  }

  function hasGroupAvatarSignal(row) {
    if (
      row.querySelector(
        '[data-icon*="default-group"], [data-icon*="group"], [data-icon*="community"], [aria-label*="grupo" i], [aria-label*="group" i], img[alt*="grupo" i]'
      )
    ) {
      return true;
    }
    const avatarSvg = row.querySelector('svg[data-icon]');
    if (avatarSvg) {
      const iconName = (avatarSvg.getAttribute('data-icon') || '').toLowerCase();
      if (iconName.includes('group') || iconName.includes('community')) return true;
    }
    return false;
  }

  function readVisibleMessageSenders(main) {
    const results = new Map();
    main.querySelectorAll('[data-pre-plain-text]').forEach((node) => {
      const pre = node.getAttribute('data-pre-plain-text') || '';
      const authorPart = pre.replace(/^\[[^\]]+\]\s*/, '').replace(/:\s*$/, '').trim();
      if (!authorPart) return;
      extractAllPhoneCandidates(authorPart).forEach((phone) => {
        results.set(phone, {
          name: authorPart !== phone ? authorPart.replace(phone, '').trim() : '',
          phone,
          sourceType: 'message_author'
        });
      });
    });

    main.querySelectorAll('span[dir="auto"], span[aria-label], span[title]').forEach((sp) => {
      const txt = cleanInvisibleUnicode(sp.getAttribute('title') || sp.textContent || '');
      if (/^\+\d[\d\s().-]{7,24}\d$/.test(txt) && !results.has(txt)) {
        results.set(txt, { name: '', phone: txt, sourceType: 'message_header' });
      }
    });

    return Array.from(results.values());
  }

  function getActiveMainChatTitle() {
    const main = document.getElementById('main');
    if (!main) return '';
    const header = main.querySelector('header');
    if (!header) return '';
    const titleEl =
      header.querySelector('[data-testid="conversation-info-header-chat-title"] span') ||
      header.querySelector('[data-testid="conversation-info-header-chat-title"]') ||
      header.querySelector('span[title][dir="auto"]') ||
      header.querySelector('span[dir="auto"]');
    return titleEl ? cleanInvisibleUnicode(titleEl.getAttribute('title') || titleEl.textContent || '') : '';
  }

  function getGroupInfoContainers() {
    const containers = [];
    const dialog = document.querySelector('[role="dialog"]');
    if (dialog) containers.push(dialog);
    const byId = document.querySelector('[data-testid="chat-info-drawer"]');
    if (byId && !containers.includes(byId)) containers.push(byId);
    document.querySelectorAll('#app section').forEach((sec) => {
      if (sec.closest('#side') || sec.closest('#main')) return;
      if (!containers.includes(sec)) containers.push(sec);
    });

    // Fallback: em builds recentes do WhatsApp Web o painel lateral direito pode ser <div> e não <section>
    const appRoot = document.getElementById('app');
    if (appRoot) {
      const markers = Array.from(appRoot.querySelectorAll('span, div, h1, h2')).filter((el) => {
        if (el.children.length > 1) return false;
        if (el.closest('#side') || el.closest('#main') || el.closest('[role="dialog"]') || el.closest('#wa-ge-host-root')) {
          return false;
        }
        const t = cleanInvisibleUnicode(el.textContent || '');
        return /^(dados do grupo|group info|adicionar membro|adicionar participante)$/i.test(t);
      });
      markers.forEach((m) => {
        let cur = m.parentElement;
        let best = null;
        for (let depth = 0; depth < 9 && cur && cur !== appRoot; depth += 1) {
          const rect = cur.getBoundingClientRect();
          if (rect.height >= 360 && rect.width >= 240 && rect.width <= 620) {
            best = cur;
          }
          cur = cur.parentElement;
        }
        if (best && !containers.includes(best)) {
          containers.push(best);
        }
      });
    }

    return { containers, dialog };
  }

  function readOpenGroupInfoDrawer() {
    const { containers, dialog } = getGroupInfoContainers();
    if (containers.length === 0) return null;

    let participantCount = null;
    const participantsMap = new Map();

    const IGNORE_LINE_RE =
      /^(admin|administrador|admin do grupo|você|you|adicionar|add|convidar|invite|convidar via link|ver tudo|ver todos|ver mais|view all|show all|pesquisar|search|sair do grupo|denunciar|dados do grupo|group info|mídia, links e docs|mensagens temporárias|criptografia|silenciar|favoritos|notificações|privacidade avançada|permissões|fechar|ok|cancelar)$/i;

    containers.forEach((container) => {
      const text = cleanInvisibleUnicode(container.innerText || '');
      const countMatch = text.match(/(\d{1,5})\s+(participantes|membros|participants|members)/i);
      if (countMatch && !participantCount) {
        participantCount = Number.parseInt(countMatch[1], 10);
      }

      const hasParticipantsContext =
        container === dialog ||
        /participantes|membros|participants|members|ver tudo|ver todos|view all/i.test(text);
      if (!hasParticipantsContext) return;

      // 1. Leitura por linhas estruturadas (inclusive div[tabindex])
      const rawItems = Array.from(
        container.querySelectorAll(
          '[role="listitem"], [role="button"], [role="row"], [data-testid="cell-frame-container"], div[tabindex="-1"], div[tabindex="0"]'
        )
      );
      const itemSet = new Set(rawItems);
      const topItems = rawItems.filter((item) => {
        let parent = item.parentElement;
        while (parent && parent !== container) {
          if (itemSet.has(parent)) return false;
          parent = parent.parentElement;
        }
        return true;
      });

      topItems.forEach((item) => {
        const itemText = cleanInvisibleUnicode(item.innerText || '');
        if (!itemText) return;
        const titleTexts = Array.from(item.querySelectorAll('span[title], [aria-label]'))
          .map((s) => cleanInvisibleUnicode(s.getAttribute('title') || s.getAttribute('aria-label') || ''))
          .filter(Boolean);
        const lines = Array.from(
          new Set([...itemText.split('\n').map((l) => cleanInvisibleUnicode(l)).filter(Boolean), ...titleTexts])
        );

        const foundPhones = [];
        let foundName = '';
        for (const line of lines) {
          if (IGNORE_LINE_RE.test(line)) continue;
          if (/^(ver tudo|ver todos|ver mais|view all|show all)/i.test(line)) continue;
          const candidates = extractAllPhoneCandidates(line);
          if (candidates.length > 0) {
            candidates.forEach((c) => {
              if (!foundPhones.includes(c)) foundPhones.push(c);
            });
          } else if (!foundName && line.length >= 2 && line.length <= 80 && !/participantes|membros|participants|members/i.test(line)) {
            foundName = line.replace(/^~\s*/, '').trim();
          }
        }

        if (foundPhones.length > 0) {
          foundPhones.forEach((ph) => {
            participantsMap.set(`P::${ph}`, {
              name: foundName,
              phone: ph,
              sourceType: container === dialog ? 'group_view_all_dialog' : 'group_info_drawer'
            });
          });
        } else if (foundName && !IGNORE_LINE_RE.test(foundName)) {
          participantsMap.set(`N::${foundName}`, {
            name: foundName,
            phone: '',
            sourceType: 'saved_contact_no_phone'
          });
        }
      });

      // 2. Varredura direta de fallback por spans com números (caso WhatsApp omita role="listitem")
      container.querySelectorAll('span[title], span[dir="auto"], span[aria-label]').forEach((sp) => {
        const rawText = cleanInvisibleUnicode(
          sp.getAttribute('title') || sp.getAttribute('aria-label') || sp.textContent || ''
        );
        if (!rawText) return;
        const candidates = extractAllPhoneCandidates(rawText);
        if (candidates.length === 0) return;

        // Tenta capturar nome exibido na mesma linha visual
        let siblingName = '';
        let rowBox = sp.parentElement;
        for (let depth = 0; depth < 4 && rowBox && rowBox !== container; depth += 1) {
          const rect = rowBox.getBoundingClientRect();
          if (rect.height >= 36 && rect.height <= 125) {
            const spansInRow = Array.from(rowBox.querySelectorAll('span[title], span[dir="auto"]'));
            for (const candSp of spansInRow) {
              const t = cleanInvisibleUnicode(candSp.getAttribute('title') || candSp.textContent || '');
              if (
                t &&
                t.length >= 2 &&
                t.length <= 70 &&
                !IGNORE_LINE_RE.test(t) &&
                extractAllPhoneCandidates(t).length === 0
              ) {
                siblingName = t.replace(/^~\s*/, '').trim();
                break;
              }
            }
            break;
          }
          rowBox = rowBox.parentElement;
        }

        candidates.forEach((ph) => {
          const k = `P::${ph}`;
          if (!participantsMap.has(k)) {
            participantsMap.set(k, {
              name: siblingName,
              phone: ph,
              sourceType: container === dialog ? 'group_view_all_span' : 'group_info_span'
            });
          } else if (siblingName && !participantsMap.get(k).name) {
            participantsMap.set(k, { ...participantsMap.get(k), name: siblingName });
          }
        });
      });
    });

    if (!participantCount && participantsMap.size === 0) return null;
    return { participantCount, participants: Array.from(participantsMap.values()) };
  }

  function readActiveGroupHeader() {
    const main = document.getElementById('main');
    if (!main) return null;
    const header = main.querySelector('header');
    if (!header) return null;

    const titleEl =
      header.querySelector('[data-testid="conversation-info-header-chat-title"] span') ||
      header.querySelector('[data-testid="conversation-info-header-chat-title"]') ||
      header.querySelector('span[title][dir="auto"]') ||
      header.querySelector('span[dir="auto"]');
    const name = titleEl ? cleanInvisibleUnicode(titleEl.getAttribute('title') || titleEl.textContent || '') : '';
    if (!name) return null;

    const hasGroupIcon = Boolean(header.querySelector('[data-icon*="group"], [data-icon*="community"]'));
    const subtitleCandidates = Array.from(header.querySelectorAll('span[title], span[dir="auto"], span'))
      .map((sp) => cleanInvisibleUnicode(sp.getAttribute('title') || sp.textContent || ''))
      .filter((text) => text && text !== name && text.length > 2);

    const drawerData = readOpenGroupInfoDrawer();
    const messageSenders = readVisibleMessageSenders(main);

    const looksLikeGroup =
      subtitleCandidates.some((s) => /,/.test(s) || /participante|membro|participant|member|dados do grupo|group info|você|you/i.test(s)) ||
      hasGroupIcon ||
      Boolean(drawerData) ||
      messageSenders.length > 0;

    if (!looksLikeGroup) {
      return { isGroup: false, name, participantCount: null, participants: [] };
    }

    const participantsMap = new Map();

    subtitleCandidates.forEach((subtitle) => {
      if (/dados do grupo|group info|clique aqui|click here/i.test(subtitle) && !/\d{6,}/.test(subtitle)) return;
      subtitle.split(',').forEach((token) => {
        const cleaned = token.trim();
        if (!cleaned || /^(você|you)$/i.test(cleaned)) return;
        extractAllPhoneCandidates(cleaned).forEach((phone) => {
          participantsMap.set(`P::${phone}`, { name: '', phone, sourceType: 'header_subtitle' });
        });
      });
    });

    messageSenders.forEach((s) => {
      const k = s.phone ? `P::${s.phone}` : `N::${s.name}`;
      if (!participantsMap.has(k)) participantsMap.set(k, s);
    });

    if (drawerData?.participants) {
      drawerData.participants.forEach((p) => {
        const k = p.phone ? `P::${p.phone}` : `N::${p.name}`;
        if (!participantsMap.has(k)) participantsMap.set(k, p);
        else if (p.name && !participantsMap.get(k).name) {
          participantsMap.set(k, { ...participantsMap.get(k), name: p.name });
        }
      });
    }

    return {
      isGroup: true,
      name,
      participantCount: drawerData?.participantCount || (participantsMap.size > 0 ? participantsMap.size : null),
      participants: Array.from(participantsMap.values())
    };
  }

  function scanVisibleGroups(assumeGroupsFilter = false) {
    const status = getConnectionStatus();
    if (!status.connected) {
      return { ok: false, status, groups: [], totalRows: 0, groupsFilterActive: false };
    }

    const paneSide = getChatListContainer();
    const rows = getChatRows(paneSide);
    const groupsFilterActive = assumeGroupsFilter || isWhatsAppGroupsFilterActive();
    const activeGroup = readActiveGroupHeader();

    const discovered = new Map();

    rows.forEach((row) => {
      const name = extractTitleFromRow(row);
      if (!name) return;
      const matchesActive = Boolean(activeGroup && activeGroup.isGroup && activeGroup.name === name);
      const isGroup =
        groupsFilterActive ||
        matchesActive ||
        hasGroupAvatarSignal(row) ||
        hasSenderPrefixInPreview(row, name);

      if (isGroup) {
        const id = createStableId(name);
        if (!discovered.has(id)) {
          discovered.set(id, {
            id,
            name,
            participantCount: matchesActive ? activeGroup.participantCount : null,
            participants: matchesActive ? activeGroup.participants : [],
            lastSyncedAt: new Date().toISOString()
          });
        }
      }
    });

    if (activeGroup && activeGroup.isGroup) {
      const id = createStableId(activeGroup.name);
      const prev = discovered.get(id);
      discovered.set(id, {
        id,
        name: activeGroup.name,
        participantCount: activeGroup.participantCount ?? prev?.participantCount ?? null,
        participants: activeGroup.participants,
        lastSyncedAt: new Date().toISOString()
      });
    }

    return {
      ok: true,
      status,
      groups: Array.from(discovered.values()),
      totalRows: rows.length,
      groupsFilterActive
    };
  }

  function findScrollableElement(root) {
    if (!root) return null;
    const candidates = [root, ...Array.from(root.querySelectorAll('div, section'))];
    if (root.parentElement && root.parentElement !== document.body) {
      candidates.push(root.parentElement);
    }
    const scrollables = candidates
      .filter((el) => {
        const st = window.getComputedStyle(el);
        const overflowScrollable =
          st.overflowY === 'auto' || st.overflowY === 'scroll' || st.overflowY === 'overlay';
        return overflowScrollable && el.scrollHeight > el.clientHeight + 12;
      })
      .sort((a, b) => (b.scrollHeight - b.clientHeight) - (a.scrollHeight - a.clientHeight));

    if (scrollables.length > 0) return scrollables[0];
    if (root.scrollHeight > root.clientHeight + 12) return root;
    const anyTaller = candidates.find((el) => el.scrollHeight > el.clientHeight + 40);
    return anyTaller || null;
  }

  function waitMs(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  async function autoScrollAndScanGroups(assumeGroupsFilter = false) {
    const status = getConnectionStatus();
    if (!status.connected) return { ok: false, status, groups: [], totalRows: 0, groupsFilterActive: false };

    const paneSide = getChatListContainer();
    const scroller = findScrollableElement(paneSide);
    const aggregated = new Map();
    let maxRows = 0;

    const collect = () => {
      const res = scanVisibleGroups(assumeGroupsFilter);
      maxRows = Math.max(maxRows, res.totalRows || 0);
      (res.groups || []).forEach((g) => {
        const prev = aggregated.get(g.id);
        aggregated.set(g.id, {
          ...g,
          participantCount: g.participantCount ?? prev?.participantCount ?? null,
          participants: g.participants?.length ? g.participants : prev?.participants || []
        });
      });
    };

    collect();

    if (scroller && scroller.scrollHeight > scroller.clientHeight + 12) {
      const originalTop = scroller.scrollTop;
      const step = Math.max(220, Math.floor(scroller.clientHeight * 0.58));
      scroller.scrollTop = 0;
      scroller.dispatchEvent(new Event('scroll', { bubbles: true }));
      await waitMs(280);
      collect();

      let stallCount = 0;
      for (let i = 0; i < 250; i += 1) {
        const prevTop = scroller.scrollTop;
        scroller.scrollTop = prevTop + step;
        scroller.dispatchEvent(new Event('scroll', { bubbles: true }));
        await waitMs(220);
        collect();

        const reachedBottom = scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 4;
        if (scroller.scrollTop === prevTop || reachedBottom) {
          stallCount += 1;
          if (reachedBottom && stallCount >= 2) break;
          if (scroller.scrollTop === prevTop && stallCount >= 2) break;
          await waitMs(220);
        } else {
          stallCount = 0;
        }
      }
      scroller.scrollTop = originalTop;
      scroller.dispatchEvent(new Event('scroll', { bubbles: true }));
      await waitMs(140);
    }

    return {
      ok: true,
      status,
      groups: Array.from(aggregated.values()),
      totalRows: maxRows,
      groupsFilterActive: assumeGroupsFilter || isWhatsAppGroupsFilterActive()
    };
  }

  function focusGroupInWhatsApp(groupName) {
    const paneSide = getChatListContainer();
    if (!paneSide) return { ok: false, error: 'Lista de conversas não disponível.' };
    const candidates = Array.from(paneSide.querySelectorAll('span[title], span[dir="auto"]'));
    const match = candidates.find((el) => cleanInvisibleUnicode(el.getAttribute('title') || el.textContent || '') === groupName);
    if (!match) {
      return { ok: false, error: 'Grupo não visível na janela atual da lista.' };
    }
    const row = match.closest('[role="listitem"], [role="row"], [data-testid="cell-frame-container"], [tabindex="-1"]') || match;
    row.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    row.click();
    return { ok: true };
  }

  async function focusGroupInWhatsAppAsync(groupName) {
    let res = focusGroupInWhatsApp(groupName);
    if (!res.ok) {
      if (!isWhatsAppGroupsFilterActive()) {
        const tabRes = clickWhatsAppGroupsTab();
        if (tabRes.ok) await waitMs(350);
      }
      const paneSide = getChatListContainer();
      const scroller = findScrollableElement(paneSide);
      if (scroller && scroller.scrollHeight > scroller.clientHeight + 20) {
        const step = Math.max(240, Math.floor(scroller.clientHeight * 0.7));
        scroller.scrollTop = 0;
        await waitMs(160);
        res = focusGroupInWhatsApp(groupName);
        for (let i = 0; i < 30 && !res.ok; i += 1) {
          const prevTop = scroller.scrollTop;
          scroller.scrollTop = prevTop + step;
          await waitMs(160);
          res = focusGroupInWhatsApp(groupName);
          if (scroller.scrollTop === prevTop || scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 4) {
            break;
          }
        }
      }
    }

    if (!res.ok) return res;

    // Aguarda #main header refletir o grupo clicado
    for (let i = 0; i < 16; i += 1) {
      const mainTitle = cleanInvisibleUnicode(
        document.querySelector('#main header [data-testid="conversation-info-header-chat-title"] span')?.textContent ||
          document.querySelector('#main header span[title][dir="auto"]')?.getAttribute('title') ||
          document.querySelector('#main header span[dir="auto"]')?.textContent ||
          ''
      );
      if (mainTitle === groupName) {
        await waitMs(220);
        return { ok: true };
      }
      await waitMs(130);
    }

    return { ok: true };
  }

  function openActiveGroupInfoDrawer() {
    const main = document.getElementById('main');
    if (!main) return { ok: false, error: 'Abra um grupo primeiro no WhatsApp Web.' };
    const header = main.querySelector('header');
    if (!header) return { ok: false, error: 'Cabeçalho da conversa não encontrado.' };
    const clickable =
      header.querySelector('[data-testid="conversation-info-header"]') ||
      header.querySelector('[data-testid="conversation-info-header-chat-title"]')?.closest('[role="button"]') ||
      header.querySelector('[data-testid="conversation-info-header-chat-title"]') ||
      header.querySelector('span[title]')?.closest('[role="button"]') ||
      header.querySelector('span[title]') ||
      header.querySelector('[role="button"]') ||
      header;
    clickable.click();
    return { ok: true };
  }

  function clickViewAllParticipantsIfPresent() {
    const { containers } = getGroupInfoContainers();
    for (const sec of containers) {
      const candidates = Array.from(sec.querySelectorAll('button, [role="button"], span, div'));
      const btn = candidates.find((c) => {
        if (c.children.length > 2) return false;
        const t = cleanInvisibleUnicode(c.textContent || '');
        return /^(ver tudo|ver todos|ver mais|view all|show all|exibir tudo)/i.test(t);
      });
      if (btn) {
        const target = btn.closest('button, [role="button"]') || btn;
        target.click();
        return true;
      }
    }
    return false;
  }

  async function closeParticipantsDialog() {
    const dialog = document.querySelector('[role="dialog"]');
    if (!dialog) return;
    const closeBtn =
      dialog.querySelector('button[aria-label*="Fechar" i], button[aria-label*="Close" i], [role="button"][aria-label*="Fechar" i], [role="button"][aria-label*="Close" i]') ||
      dialog.querySelector('[data-icon="x"], [data-icon="back"]')?.closest('button, [role="button"]');
    if (closeBtn) {
      await simulateHumanTap(closeBtn);
    } else {
      await pressHumanEscape();
    }
    await waitMs(240);
  }

  /**
   * Varre profundamente todos os participantes visíveis do grupo aberto:
   * abre "Dados do grupo", abre "Ver tudo" se existir e rola a lista virtualizada.
   */
  async function deepScanActiveGroupParticipants() {
    const main = document.getElementById('main');
    if (!main) {
      return { ok: false, error: 'Abra um grupo no WhatsApp Web primeiro.' };
    }

    const initialDrawer = readOpenGroupInfoDrawer();
    if (!initialDrawer) {
      openActiveGroupInfoDrawer();
      await waitMs(520);
    }

    const clickedViewAll = clickViewAllParticipantsIfPresent();
    if (clickedViewAll) {
      await waitMs(480);
    }

    const aggregated = new Map();
    let bestName = '';
    let bestCount = null;

    const collectNow = () => {
      const active = readActiveGroupHeader();
      if (!active || !active.isGroup) return;
      bestName = active.name || bestName;
      if (typeof active.participantCount === 'number') {
        bestCount = Math.max(bestCount || 0, active.participantCount);
      }
      (active.participants || []).forEach((p) => {
        const key = p.phone ? `P::${p.phone}` : `N::${(p.name || '').toLowerCase()}`;
        if (!aggregated.has(key)) {
          aggregated.set(key, p);
        } else if (p.name && !aggregated.get(key).name) {
          aggregated.set(key, { ...aggregated.get(key), name: p.name });
        }
      });
    };

    collectNow();

    // Localiza o container rolável real (modal "Ver tudo" ou section de Dados do Grupo)
    const { containers, dialog } = getGroupInfoContainers();
    const preferredSection =
      containers.find(
        (c) => c !== dialog && /participantes|membros|participants|members/i.test(cleanInvisibleUnicode(c.innerText || ''))
      ) || containers.find((c) => c !== dialog);

    const scrollTarget = findScrollableElement(dialog) || findScrollableElement(preferredSection);

    if (scrollTarget && scrollTarget.scrollHeight > scrollTarget.clientHeight + 20) {
      const originalTop = scrollTarget.scrollTop;
      const step = Math.max(200, Math.floor(scrollTarget.clientHeight * 0.65));
      scrollTarget.scrollTop = 0;
      await waitMs(160);
      collectNow();

      for (let i = 0; i < 65; i += 1) {
        const prevTop = scrollTarget.scrollTop;
        scrollTarget.scrollTop = prevTop + step;
        await waitMs(170);
        collectNow();
        if (scrollTarget.scrollTop === prevTop || scrollTarget.scrollTop + scrollTarget.clientHeight >= scrollTarget.scrollHeight - 4) {
          break;
        }
      }
      scrollTarget.scrollTop = originalTop;
    }

    if (!bestName) {
      const fallback = readActiveGroupHeader();
      if (!fallback || !fallback.isGroup) {
        return { ok: false, error: 'A conversa aberta não foi identificada como grupo.' };
      }
      bestName = fallback.name;
    }

    return {
      ok: true,
      activeGroup: {
        isGroup: true,
        name: bestName,
        participantCount: bestCount,
        participants: Array.from(aggregated.values())
      }
    };
  }

  // =========================================================================
  // 4. ESTADO LOCAL + SHADOW DOM UI (ZERO IFRAME, ZERO POSTMESSAGE)
  // =========================================================================

  const state = {
    sidebarOpen: false,
    activeTab: 'groups',
    groups: [],
    groupSearch: '',
    selectedGroupsCount: 0,
    uniqueRecords: [],
    allProcessedRecords: [],
    stats: {
      totalProcessed: 0,
      totalValid: 0,
      totalUnique: 0,
      totalDuplicates: 0,
      totalInvalid: 0,
      totalReview: 0
    },
    contactSearch: '',
    statusFilter: 'all',
    groupFilter: 'ALL',
    lastScanDiag: 'Aguardando leitura de grupos do WhatsApp Web...',
    addJobRunning: false,
    addJobAborted: false,
    cdpActive: false,
    addTargetGroupId: '',
    addQueueItems: [],
    addReportItems: [],
    addReportFilter: 'all'
  };

  const DESKTOP_STORAGE_KEY = 'wa_ge_desktop_cache_v1';

  function saveToStorage() {
    const payload = {
      groupsCache: state.groups,
      processedContacts: {
        selectedGroupsCount: state.selectedGroupsCount,
        uniqueRecords: state.uniqueRecords,
        allProcessedRecords: state.allProcessedRecords,
        baseStats: state.stats
      }
    };
    try {
      if (typeof chrome !== 'undefined' && chrome.storage?.local?.set) {
        chrome.storage.local.set(payload);
        return;
      }
    } catch {
      // Ignora erro de contexto Chrome e usa localStorage abaixo
    }
    try {
      window.localStorage.setItem(DESKTOP_STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Ignora se quota excedida
    }
  }

  function loadFromStorage(callback) {
    const applySaved = (saved) => {
      if (saved && Array.isArray(saved.groupsCache)) {
        state.groups = saved.groupsCache;
      }
      if (saved && saved.processedContacts) {
        state.selectedGroupsCount = saved.processedContacts.selectedGroupsCount || 0;
        state.uniqueRecords = Array.isArray(saved.processedContacts.uniqueRecords) ? saved.processedContacts.uniqueRecords : [];
        state.allProcessedRecords = Array.isArray(saved.processedContacts.allProcessedRecords) ? saved.processedContacts.allProcessedRecords : [];
        if (saved.processedContacts.baseStats) {
          state.stats = saved.processedContacts.baseStats;
        }
      }
      callback();
    };

    try {
      if (typeof chrome !== 'undefined' && chrome.storage?.local?.get) {
        chrome.storage.local.get(['groupsCache', 'processedContacts'], (saved) => applySaved(saved));
        return;
      }
    } catch {
      // Fallback para localStorage no App Desktop Windows
    }

    try {
      const raw = window.localStorage.getItem(DESKTOP_STORAGE_KEY);
      applySaved(raw ? JSON.parse(raw) : null);
    } catch {
      callback();
    }
  }

  function mergeParticipants(currentList, incomingList) {
    const map = new Map();
    (currentList || []).forEach((p) => {
      map.set(`${p.phone || ''}::${p.name || ''}`.toLowerCase(), p);
    });
    (incomingList || []).forEach((p) => {
      if (!p || (!p.phone && !p.name)) return;
      map.set(`${p.phone || ''}::${p.name || ''}`.toLowerCase(), {
        name: p.name || '',
        phone: p.phone || '',
        sourceType: p.sourceType || 'whatsapp_dom'
      });
    });
    return Array.from(map.values());
  }

  function mergeDiscoveredGroups(incomingGroups) {
    const mergedMap = new Map(state.groups.map((g) => [g.id, g]));
    (incomingGroups || []).forEach((inc) => {
      const existing = mergedMap.get(inc.id);
      mergedMap.set(inc.id, {
        id: inc.id,
        name: inc.name || existing?.name || 'Grupo sem nome',
        participantCount: typeof inc.participantCount === 'number' ? inc.participantCount : existing?.participantCount ?? null,
        selected: existing ? existing.selected : Boolean(inc.selected),
        participants: mergeParticipants(existing?.participants || [], inc.participants || []),
        lastSyncedAt: inc.lastSyncedAt || existing?.lastSyncedAt || null
      });
    });
    state.groups = Array.from(mergedMap.values());
  }

  // Host Shadow DOM
  const hostRoot = document.createElement('div');
  hostRoot.id = 'wa-ge-host-root';
  document.body.appendChild(hostRoot);

  const shadow = hostRoot.attachShadow({ mode: 'open' });

  const SHADOW_CSS = `
    :host { all: initial; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #0f172a; }
    * { box-sizing: border-box; }
    .wa-ge-toggle {
      position: fixed; bottom: 22px; right: 22px; z-index: 999998;
      display: inline-flex; align-items: center; gap: 8px; padding: 10px 16px;
      border-radius: 10px; border: 1px solid rgba(30, 58, 138, 0.35);
      background: #0F172A; color: #FFFFFF; font-size: 12px; font-weight: 700;
      letter-spacing: 0.02em; cursor: pointer; box-shadow: 0 8px 24px rgba(15, 23, 42, 0.28);
      transition: transform 160ms ease, background-color 160ms ease;
    }
    .wa-ge-toggle:hover { background: #1E3A8A; transform: translateY(-1px); }
    .wa-ge-drawer {
      position: fixed; top: 0; right: 0; width: 440px; max-width: 100vw; height: 100vh;
      z-index: 999999; background: #F8FAFC; border-left: 1px solid #CBD5E1;
      box-shadow: -8px 0 32px rgba(15, 23, 42, 0.18); display: flex; flex-direction: column;
      transform: translateX(100%); transition: transform 200ms cubic-bezier(0.16, 1, 0.3, 1);
      font-size: 13px; line-height: 1.45;
    }
    .wa-ge-drawer.is-open { transform: translateX(0); }
    .app-header { background: #0F172A; color: #FFFFFF; padding: 14px 16px; border-bottom: 1px solid #1E293B; flex-shrink: 0; }
    .header-top { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
    .brand-lockup { display: flex; align-items: center; gap: 10px; }
    .brand-mark { width: 28px; height: 28px; border-radius: 7px; background: #1E3A8A; border: 1px solid rgba(255,255,255,0.18); display: flex; align-items: center; justify-content: center; flex-shrink: 0; }
    .brand-title { margin: 0; font-size: 13px; font-weight: 700; letter-spacing: 0.02em; color: #FFFFFF; }
    .conn-line { display: flex; align-items: center; gap: 6px; margin-top: 3px; font-size: 11px; color: #CBD5E1; }
    .conn-dot { width: 7px; height: 7px; border-radius: 999px; background: #94A3B8; flex-shrink: 0; }
    .conn-dot.is-online { background: #22C55E; }
    .conn-dot.is-warning { background: #F59E0B; }
    .header-actions { display: flex; align-items: center; gap: 6px; }
    .nav-tabs { display: grid; grid-template-columns: repeat(4, 1fr); gap: 4px; padding: 8px 10px; background: #FFFFFF; border-bottom: 1px solid #E2E8F0; flex-shrink: 0; }
    .nav-tab { border: none; background: transparent; color: #475569; font-size: 11.5px; font-weight: 600; padding: 7px 5px; border-radius: 6px; cursor: pointer; white-space: nowrap; }
    .nav-tab:hover { background: #F1F5F9; color: #0F172A; }
    .nav-tab.is-active { background: #1E3A8A; color: #FFFFFF; }
    .progress-track { width: 100%; height: 7px; background: #E2E8F0; border-radius: 999px; overflow: hidden; }
    .progress-fill { height: 100%; width: 0%; background: #1D4ED8; transition: width 180ms ease; }
    .main-scroll { flex: 1; overflow-y: auto; padding: 14px; display: flex; flex-direction: column; gap: 12px; }
    .tab-panel { display: none; flex-direction: column; gap: 12px; }
    .tab-panel.is-active { display: flex; }
    .surface-card { background: #FFFFFF; border: 1px solid #E2E8F0; border-radius: 10px; padding: 12px; }
    .section-header { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 10px; }
    .section-title { margin: 0; font-size: 12px; font-weight: 700; color: #0F172A; }
    .section-meta { font-size: 11px; color: #64748B; font-variant-numeric: tabular-nums; }
    .btn { display: inline-flex; align-items: center; justify-content: center; gap: 5px; padding: 7px 11px; font-size: 12px; font-weight: 600; border-radius: 6px; border: 1px solid transparent; cursor: pointer; white-space: nowrap; font-family: inherit; }
    .btn:disabled { opacity: 0.5; cursor: not-allowed; }
    .btn-sm { padding: 5px 9px; font-size: 11px; }
    .btn-full { width: 100%; }
    .btn-primary { background: #1D4ED8; color: #FFFFFF; }
    .btn-primary:hover:not(:disabled) { background: #1E40AF; }
    .btn-navy { background: #0F172A; color: #FFFFFF; }
    .btn-navy:hover:not(:disabled) { background: #1E293B; }
    .btn-secondary { background: #FFFFFF; color: #0F172A; border-color: #CBD5E1; }
    .btn-secondary:hover:not(:disabled) { background: #F1F5F9; }
    .btn-ghost { background: transparent; color: #E2E8F0; border-color: rgba(255,255,255,0.2); padding: 5px 9px; font-size: 11px; }
    .btn-ghost:hover { background: rgba(255,255,255,0.12); }
    .btn-danger { background: #FFFFFF; color: #B91C1C; border-color: #FECACA; }
    .btn-danger:hover { background: #FEF2F2; }
    .btn-row { display: flex; flex-wrap: wrap; gap: 6px; }
    .input-field, .select-field, .textarea-field { width: 100%; padding: 7px 10px; font-size: 12px; color: #0F172A; background: #FFFFFF; border: 1px solid #CBD5E1; border-radius: 6px; outline: none; font-family: inherit; }
    .input-field:focus, .select-field:focus, .textarea-field:focus { border-color: #1D4ED8; }
    .group-list { display: flex; flex-direction: column; gap: 6px; max-height: 270px; overflow-y: auto; margin-top: 8px; }
    .group-item { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 8px 10px; border: 1px solid #E2E8F0; border-radius: 8px; background: #FFFFFF; }
    .group-item.is-selected { border-color: #1D4ED8; background: #EFF6FF; }
    .group-left { display: flex; align-items: center; gap: 8px; min-width: 0; flex: 1; cursor: pointer; }
    .group-badge { width: 26px; height: 26px; border-radius: 6px; background: #F1F5F9; color: #1E3A8A; display: flex; align-items: center; justify-content: center; font-size: 10px; font-weight: 700; flex-shrink: 0; }
    .group-info { min-width: 0; flex: 1; }
    .group-name { font-size: 12px; font-weight: 600; color: #0F172A; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .group-sub { font-size: 11px; color: #64748B; font-variant-numeric: tabular-nums; }
    .metrics-grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 8px; }
    .metric-box { background: #FFFFFF; border: 1px solid #E2E8F0; border-radius: 8px; padding: 9px 10px; }
    .metric-label { font-size: 11px; color: #64748B; }
    .metric-value { font-size: 16px; font-weight: 700; color: #0F172A; font-variant-numeric: tabular-nums; }
    .table-wrap { border: 1px solid #E2E8F0; border-radius: 8px; overflow: auto; max-height: 280px; background: #FFFFFF; }
    .data-table { width: 100%; border-collapse: collapse; font-size: 11.5px; }
    .data-table th { position: sticky; top: 0; background: #F1F5F9; color: #475569; font-weight: 600; text-align: left; padding: 7px 8px; border-bottom: 1px solid #E2E8F0; }
    .data-table td { padding: 7px 8px; border-bottom: 1px solid #E2E8F0; vertical-align: middle; }
    .mono { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-variant-numeric: tabular-nums; }
    .notice-box { padding: 10px; border-radius: 8px; border: 1px solid #BFDBFE; background: #EFF6FF; color: #1E3A8A; font-size: 11.5px; line-height: 1.45; }
    .empty-state { padding: 18px 12px; text-align: center; color: #64748B; font-size: 12px; border: 1px dashed #CBD5E1; border-radius: 8px; }
    .toast-bar { margin: 0 14px 10px; padding: 8px 10px; border-radius: 6px; background: #0F172A; color: #FFFFFF; font-size: 11.5px; display: none; align-items: center; justify-content: space-between; }
    .toast-bar.is-visible { display: flex; }
  `;

  const styleEl = document.createElement('style');
  styleEl.textContent = SHADOW_CSS;
  shadow.appendChild(styleEl);

  function el(tag, attrs = {}, ...children) {
    const node = document.createElement(tag);
    Object.entries(attrs).forEach(([k, v]) => {
      if (v === null || v === undefined) return;
      if (k === 'class') node.className = v;
      else if (k === 'style') node.setAttribute('style', v);
      else if (k === 'checked') node.checked = Boolean(v);
      else node.setAttribute(k, String(v));
    });
    children.flat().forEach((child) => {
      if (child === null || child === undefined || child === false) return;
      if (typeof child === 'string' || typeof child === 'number') {
        node.appendChild(document.createTextNode(String(child)));
      } else {
        node.appendChild(child);
      }
    });
    return node;
  }

  function createPeopleSvg(strokeColor, size) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('width', String(size));
    svg.setAttribute('height', String(size));
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', strokeColor);
    svg.setAttribute('stroke-width', '2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    const p1 = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    p1.setAttribute('d', 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2');
    const c1 = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    c1.setAttribute('cx', '9');
    c1.setAttribute('cy', '7');
    c1.setAttribute('r', '4');
    const p2 = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    p2.setAttribute('d', 'M22 21v-2a4 4 0 0 0-3-3.87');
    const p3 = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    p3.setAttribute('d', 'M16 3.13a4 4 0 0 1 0 7.75');
    svg.append(p1, c1, p2, p3);
    return svg;
  }

  const wrapper = el('div', {},
    el('button', { id: 'toggleBtn', type: 'button', class: 'wa-ge-toggle', 'aria-label': 'Abrir WA GROUP EXTRACTOR' },
      createPeopleSvg('#60A5FA', 16),
      el('span', {}, 'WA GROUP EXTRACTOR')
    ),
    el('aside', { id: 'drawer', class: 'wa-ge-drawer', 'aria-label': 'Painel WA GROUP EXTRACTOR' },
      el('header', { class: 'app-header' },
        el('div', { class: 'header-top' },
          el('div', { class: 'brand-lockup' },
            el('div', { class: 'brand-mark' }, createPeopleSvg('#FFFFFF', 15)),
            el('div', {},
              el('h1', { class: 'brand-title' }, 'WA GROUP EXTRACTOR'),
              el('div', { class: 'conn-line' },
                el('span', { id: 'connDot', class: 'conn-dot' }),
                el('span', { id: 'connText' }, 'Verificando sessão...')
              )
            )
          ),
          el('div', { class: 'header-actions' },
            el('button', { id: 'btnRefreshHeader', type: 'button', class: 'btn btn-ghost' }, 'Atualizar'),
            el('button', { id: 'btnCloseDrawer', type: 'button', class: 'btn btn-ghost' }, 'Recolher')
          )
        )
      ),
      el('nav', { class: 'nav-tabs' },
        el('button', { type: 'button', class: 'nav-tab is-active', 'data-tab': 'groups' }, 'Grupos (', el('span', { id: 'tabGroupsCount' }, '0'), ')'),
        el('button', { type: 'button', class: 'nav-tab', 'data-tab': 'results' }, 'Resultados (', el('span', { id: 'tabResultsCount' }, '0'), ')'),
        el('button', { type: 'button', class: 'nav-tab', 'data-tab': 'importAdd' }, 'Adicionar TXT'),
        el('button', { type: 'button', class: 'nav-tab', 'data-tab': 'export' }, 'Exportar')
      ),
      el('main', { class: 'main-scroll' },
        // ABA 1: GRUPOS
        el('section', { id: 'panel-groups', class: 'tab-panel is-active' },
          el('div', { class: 'surface-card' },
            el('div', { class: 'section-header' },
              el('h2', { class: 'section-title' }, 'GRUPOS DISPONÍVEIS'),
              el('span', { class: 'section-meta' }, el('strong', { id: 'selectedGroupsBadge' }, '0'), ' selecionado(s)')
            ),
            el('div', { class: 'btn-row', style: 'margin-bottom: 8px;' },
              el('button', { id: 'btnRefreshGroups', type: 'button', class: 'btn btn-primary btn-sm' }, 'Atualizar Grupos'),
              el('button', { id: 'btnFilterWaGroups', type: 'button', class: 'btn btn-secondary btn-sm' }, 'Aba "Grupos" WA'),
              el('button', { id: 'btnAutoScrollGroups', type: 'button', class: 'btn btn-secondary btn-sm' }, 'Varrer Lista')
            ),
            el('div', { class: 'btn-row', style: 'margin-bottom: 8px;' },
              el('button', { id: 'btnReadActiveGroup', type: 'button', class: 'btn btn-navy btn-sm', style: 'flex: 1;' }, 'Ler Contatos do Grupo Aberto'),
              el('button', { id: 'btnOpenGroupInfo', type: 'button', class: 'btn btn-secondary btn-sm' }, 'Abrir Dados')
            ),
            el('div', { id: 'scanDiagnostic', style: 'font-size: 11px; color: #64748B; margin-bottom: 8px;' }, 'Aguardando leitura...'),
            el('input', { id: 'groupSearchInput', type: 'search', class: 'input-field', placeholder: 'Buscar grupo por nome...' }),
            el('div', { class: 'btn-row', style: 'margin-top: 8px;' },
              el('button', { id: 'btnSelectAllGroups', type: 'button', class: 'btn btn-secondary btn-sm' }, 'SELECIONAR TODOS'),
              el('button', { id: 'btnDeselectAllGroups', type: 'button', class: 'btn btn-secondary btn-sm' }, 'DESMARCAR TODOS')
            ),
            el('div', { id: 'groupListContainer', class: 'group-list' })
          ),
          el('div', { class: 'surface-card' },
            el('div', { class: 'section-header' },
              el('h2', { class: 'section-title' }, 'Processamento Autorizado'),
              el('span', { class: 'section-meta' }, 'Normalização + Deduplicação')
            ),
            el('div', { class: 'btn-row' },
              el('button', { id: 'btnProcessSelected', type: 'button', class: 'btn btn-navy btn-full' }, 'PROCESSAR GRUPOS SELECIONADOS'),
              el('button', { id: 'btnClearResults', type: 'button', class: 'btn btn-danger btn-sm btn-full' }, 'LIMPAR RESULTADOS')
            )
          ),
          el('div', { class: 'notice-box' },
            'Limitação do WhatsApp Web: números não salvos são lidos diretamente na lista; contatos salvos na agenda ou ocultos por privacidade aparecem sem número na tela (nenhum bypass é feito). Você pode cruzar sua agenda .vcf/.csv abaixo.'
          ),
          el('details', { class: 'surface-card' },
            el('summary', { style: 'cursor: pointer; font-weight: 600; font-size: 12px;' }, 'Cruzar Agenda (.vcf/.csv) ou Anexar Números'),
            el('div', { style: 'margin-top: 10px; display: flex; flex-direction: column; gap: 8px;' },
              el('label', { style: 'font-size: 11px; color: #475569;' }, 'Importar contatos da agenda (.vcf / .csv) para resolver nomes salvos nos grupos:'),
              el('input', { id: 'vcfUploadInput', type: 'file', accept: '.vcf,.csv,.txt', class: 'input-field' }),
              el('select', { id: 'attachGroupSelect', class: 'select-field' }),
              el('textarea', { id: 'attachContactsInput', class: 'textarea-field', rows: '3', placeholder: 'Ou cole linhas autorizadas (ex.: Nome - +55 11 99876-5432)...' }),
              el('button', { id: 'btnAttachContacts', type: 'button', class: 'btn btn-secondary btn-sm' }, 'Vincular ao Grupo')
            )
          )
        ),
        // ABA 2: RESULTADOS
        el('section', { id: 'panel-results', class: 'tab-panel' },
          el('div', { class: 'metrics-grid' },
            el('div', { class: 'metric-box' }, el('div', { class: 'metric-label' }, 'Grupos selecionados'), el('div', { id: 'metricGroups', class: 'metric-value' }, '0')),
            el('div', { class: 'metric-box' }, el('div', { class: 'metric-label' }, 'Registros processados'), el('div', { id: 'metricProcessed', class: 'metric-value' }, '0')),
            el('div', { class: 'metric-box' }, el('div', { class: 'metric-label' }, 'Números válidos'), el('div', { id: 'metricValid', class: 'metric-value', style: 'color:#15803D;' }, '0')),
            el('div', { class: 'metric-box' }, el('div', { class: 'metric-label' }, 'Números únicos'), el('div', { id: 'metricUnique', class: 'metric-value', style: 'color:#1E3A8A;' }, '0')),
            el('div', { class: 'metric-box' }, el('div', { class: 'metric-label' }, 'Duplicados removidos'), el('div', { id: 'metricDuplicates', class: 'metric-value', style: 'color:#B45309;' }, '0')),
            el('div', { class: 'metric-box' }, el('div', { class: 'metric-label' }, 'Inválidos / Revisão'), el('div', { id: 'metricInvalid', class: 'metric-value', style: 'color:#B91C1C;' }, '0'))
          ),
          el('div', { class: 'surface-card', style: 'display:flex;align-items:center;justify-content:space-between;' },
            el('span', { style: 'font-size:12px;font-weight:600;' }, 'Selecionados para exportação'),
            el('strong', { id: 'metricExportSelected', style: 'font-size:15px;color:#1D4ED8;' }, '0')
          ),
          el('div', { class: 'surface-card', style: 'display:flex;flex-direction:column;gap:8px;' },
            el('input', { id: 'contactSearchInput', type: 'search', class: 'input-field', placeholder: 'Pesquisar por número (+55...) ou nome...' }),
            el('div', { style: 'display:grid;grid-template-columns:1fr 1fr;gap:6px;' },
              el('select', { id: 'statusFilterSelect', class: 'select-field' },
                el('option', { value: 'all' }, 'Todos os status'),
                el('option', { value: 'valid' }, 'Somente válidos'),
                el('option', { value: 'duplicates' }, 'Somente duplicados'),
                el('option', { value: 'review' }, 'Necessita revisão'),
                el('option', { value: 'invalid' }, 'Somente inválidos')
              ),
              el('select', { id: 'groupFilterSelect', class: 'select-field' },
                el('option', { value: 'ALL' }, 'Todos os grupos')
              )
            ),
            el('div', { class: 'btn-row' },
              el('button', { id: 'btnSelectAllContacts', type: 'button', class: 'btn btn-secondary btn-sm' }, 'Selecionar todos'),
              el('button', { id: 'btnDeselectAllContacts', type: 'button', class: 'btn btn-secondary btn-sm' }, 'Desmarcar'),
              el('button', { id: 'btnCopySelected', type: 'button', class: 'btn btn-primary btn-sm' }, 'Copiar')
            )
          ),
          el('div', { class: 'table-wrap' },
            el('table', { class: 'data-table' },
              el('thead', {},
                el('tr', {},
                  el('th', { style: 'width:32px;' }, 'Sel.'),
                  el('th', {}, 'Telefone'),
                  el('th', {}, 'Grupo de origem'),
                  el('th', {}, 'Status'),
                  el('th', { style: 'width:30px;' }, '')
                )
              ),
              el('tbody', { id: 'contactsTableBody' })
            )
          )
        ),
        // ABA 3: EXPORTAÇÃO
        el('section', { id: 'panel-export', class: 'tab-panel' },
          el('div', { class: 'surface-card', style: 'display:flex;flex-direction:column;gap:8px;' },
            el('div', { class: 'section-header', style: 'margin-bottom:2px;' },
              el('h2', { class: 'section-title' }, 'Exportação TXT'),
              el('span', { class: 'section-meta' }, '1 número/linha')
            ),
            el('select', { id: 'txtModeSelect', class: 'select-field' },
              el('option', { value: 'unique' }, 'Somente números únicos (padrão)'),
              el('option', { value: 'selected' }, 'Todos os selecionados'),
              el('option', { value: 'valid' }, 'Somente números válidos'),
              el('option', { value: 'combined' }, 'Grupos combinados'),
              el('option', { value: 'by_group' }, 'Um arquivo TXT por grupo')
            ),
            el('button', { id: 'btnExportTxt', type: 'button', class: 'btn btn-primary btn-full' }, 'Exportar TXT (.txt)')
          ),
          el('div', { class: 'surface-card', style: 'display:flex;flex-direction:column;gap:8px;' },
            el('div', { class: 'section-header', style: 'margin-bottom:2px;' },
              el('h2', { class: 'section-title' }, 'Exportação Excel (XLSX)'),
              el('span', { class: 'section-meta' }, 'Texto preservando +')
            ),
            el('button', { id: 'btnExportXlsxSimple', type: 'button', class: 'btn btn-navy btn-full' }, 'EXPORTAÇÃO SIMPLES (.xlsx)'),
            el('button', { id: 'btnExportXlsxDetailed', type: 'button', class: 'btn btn-secondary btn-full' }, 'EXPORTAÇÃO DETALHADA (.xlsx)')
          ),
          el('div', { class: 'surface-card', style: 'display:flex;flex-direction:column;gap:8px;' },
            el('div', { class: 'section-header', style: 'margin-bottom:2px;' },
              el('h2', { class: 'section-title' }, 'Exportação CSV (Excel)'),
              el('span', { class: 'section-meta' }, 'UTF-8 BOM')
            ),
            el('div', { class: 'btn-row' },
              el('button', { id: 'btnExportCsvSimple', type: 'button', class: 'btn btn-secondary btn-sm', style: 'flex:1;' }, 'CSV Simples'),
              el('button', { id: 'btnExportCsvDetailed', type: 'button', class: 'btn btn-secondary btn-sm', style: 'flex:1;' }, 'CSV Detalhado')
            )
          ),
          el('div', { class: 'notice-box' }, 'Todos os arquivos são gerados localmente no navegador. Nenhum dado é enviado a servidores externos.')
        ),
        // ABA 4: ADICIONAR CONTATOS VIA TXT EM GRUPO ESPECÍFICO
        el('section', { id: 'panel-importAdd', class: 'tab-panel' },
          el('div', { class: 'surface-card', style: 'display:flex;flex-direction:column;gap:8px;' },
            el('div', { class: 'section-header', style: 'margin-bottom:2px;' },
              el('h2', { class: 'section-title' }, 'ADICIONAR VIA ARQUIVO .TXT'),
              el('span', { class: 'section-meta' }, 'Automático por grupo')
            ),
            el('label', { style: 'font-size:11px;font-weight:600;color:#334155;' }, '1. Grupo de destino (você precisa ser admin):'),
            el('select', { id: 'addTargetGroupSelect', class: 'select-field' },
              el('option', { value: '' }, 'Selecione um grupo...')
            ),
            el('label', { style: 'font-size:11px;font-weight:600;color:#334155;margin-top:2px;' }, '2. Importar arquivo .txt (1 número por linha ou Nome - Telefone):'),
            el('input', { id: 'addTxtFileInput', type: 'file', accept: '.txt,.csv', class: 'input-field' }),
            el('textarea', {
              id: 'addTxtManualInput',
              class: 'textarea-field mono',
              rows: '4',
              placeholder: '+5511998765432\n+5548991234567\nJoão - 11 98888-7777'
            }),
            el('label', { style: 'display:flex;align-items:center;gap:6px;font-size:11.5px;color:#1E293B;cursor:pointer;' },
              el('input', { id: 'chkSendPrivateInvite', type: 'checkbox', checked: true }),
              el('span', {}, 'Se der erro ao adicionar, enviar convite no privado')
            ),
            el('div', { style: 'background:#F8FAFC;border:1px solid #CBD5E1;border-radius:8px;padding:8px;display:flex;flex-direction:column;gap:6px;' },
              el('div', { style: 'display:flex;align-items:center;justify-content:space-between;gap:6px;' },
                el('span', { style: 'font-size:11px;font-weight:700;color:#0F172A;' }, 'Regra de Estabilidade (Antiqueda)'),
                el('span', { id: 'stabilityBadge', style: 'font-size:10px;font-weight:700;color:#15803D;' }, 'Ativa')
              ),
              el('select', { id: 'stabilityRuleSelect', class: 'select-field', style: 'font-size:11px;padding:4px 8px;' },
                el('option', { value: 'balanced', selected: 'selected' }, 'Estável Padrão · 11–18s · pausa 50s/6 · teto 35/ciclo'),
                el('option', { value: 'ultra_safe' }, 'Ultra Estável · 16–28s · pausa 70s/5 · teto 25/ciclo'),
                el('option', { value: 'custom' }, 'Personalizado pelo intervalo abaixo')
              ),
              el('label', { style: 'display:flex;align-items:center;gap:6px;font-size:11px;color:#0F172A;font-weight:600;cursor:pointer;' },
                el('input', { id: 'chkRealTouchMode', type: 'checkbox', checked: true }),
                el('span', {}, 'Simular toques reais e digitação humana (isTrusted)')
              ),
              el('div', { style: 'display:flex;align-items:center;justify-content:space-between;gap:6px;' },
                el('label', { style: 'display:flex;align-items:center;gap:5px;font-size:11px;color:#1E293B;cursor:pointer;' },
                  el('input', { id: 'chkResumeCheckpoint', type: 'checkbox', checked: true }),
                  el('span', {}, 'Retomar de onde parou (pular já processados)')
                ),
                el('button', { id: 'btnClearCheckpoint', type: 'button', class: 'btn btn-secondary btn-sm', style: 'padding:2px 6px;font-size:10px;' }, 'Zerar histórico')
              ),
              el('label', { style: 'display:flex;align-items:center;gap:6px;font-size:11px;color:#1E293B;cursor:pointer;' },
                el('input', { id: 'chkAutoCooldown', type: 'checkbox', checked: true }),
                el('span', {}, 'Pausa automática em lote + esfriamento se WhatsApp limitar')
              )
            ),
            el('div', { style: 'display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:11px;color:#475569;' },
              el('span', { id: 'addParsedSummary' }, '0 contato(s) pronto(s)'),
              el('label', { style: 'display:inline-flex;align-items:center;gap:4px;' },
                'Pausa:',
                el('select', { id: 'addDelaySelect', class: 'select-field', style: 'width:auto;padding:3px 6px;font-size:11px;' },
                  el('option', { value: '6000' }, '6–10s (Moderado)'),
                  el('option', { value: '11000', selected: 'selected' }, '11–18s (Seguro)'),
                  el('option', { value: '16000' }, '16–28s (Ultra seguro)'),
                  el('option', { value: '24000' }, '24–38s (Máx. proteção)')
                )
              )
            ),
            el('div', { class: 'btn-row' },
              el('button', { id: 'btnStartGroupAdd', type: 'button', class: 'btn btn-primary', style: 'flex:1;' }, 'Iniciar Adição Automática'),
              el('button', { id: 'btnStopGroupAdd', type: 'button', class: 'btn btn-danger', disabled: 'disabled' }, 'Parar')
            ),
            el('div', { id: 'addProgressBox', style: 'display:none;flex-direction:column;gap:5px;padding-top:4px;' },
              el('div', { class: 'progress-track' }, el('div', { id: 'addProgressFill', class: 'progress-fill' })),
              el('div', { id: 'addProgressLabel', style: 'font-size:11px;color:#1E3A8A;font-weight:600;' }, 'Aguardando...')
            )
          ),
          el('div', { class: 'metrics-grid' },
            el('div', { class: 'metric-box' }, el('div', { class: 'metric-label' }, 'Processados'), el('div', { id: 'addMetricTotal', class: 'metric-value' }, '0')),
            el('div', { class: 'metric-box' }, el('div', { class: 'metric-label' }, 'Adicionados'), el('div', { id: 'addMetricSuccess', class: 'metric-value', style: 'color:#15803D;' }, '0')),
            el('div', { class: 'metric-box' }, el('div', { class: 'metric-label' }, 'Convite privado'), el('div', { id: 'addMetricInvited', class: 'metric-value', style: 'color:#1D4ED8;' }, '0')),
            el('div', { class: 'metric-box' }, el('div', { class: 'metric-label' }, 'Não adicionados'), el('div', { id: 'addMetricFailed', class: 'metric-value', style: 'color:#B91C1C;' }, '0'))
          ),
          el('div', { class: 'surface-card', style: 'display:flex;flex-direction:column;gap:8px;' },
            el('div', { class: 'section-header', style: 'margin-bottom:0;' },
              el('h2', { class: 'section-title' }, 'Relatório de Adição'),
              el('select', { id: 'addReportFilterSelect', class: 'select-field', style: 'width:auto;padding:4px 8px;font-size:11px;' },
                el('option', { value: 'all' }, 'Todos'),
                el('option', { value: 'added' }, 'Somente Adicionados'),
                el('option', { value: 'invited' }, 'Somente Convite Privado'),
                el('option', { value: 'failed' }, 'Somente Não Adicionados')
              )
            ),
            el('div', { class: 'btn-row' },
              el('button', { id: 'btnCopyAddedReport', type: 'button', class: 'btn btn-secondary btn-sm' }, 'Copiar Adicionados'),
              el('button', { id: 'btnCopyFailedReport', type: 'button', class: 'btn btn-secondary btn-sm' }, 'Copiar Não Adicionados'),
              el('button', { id: 'btnExportAddReportCsv', type: 'button', class: 'btn btn-secondary btn-sm' }, 'Baixar CSV')
            ),
            el('div', { class: 'table-wrap', style: 'max-height:240px;' },
              el('table', { class: 'data-table' },
                el('thead', {},
                  el('tr', {},
                    el('th', {}, 'Contato'),
                    el('th', {}, 'Resultado'),
                    el('th', {}, 'Motivo')
                  )
                ),
                el('tbody', { id: 'addReportTableBody' })
              )
            )
          ),
          el('div', { class: 'notice-box' },
            'Nota do WhatsApp Web: apenas contatos que aceitam ser adicionados diretamente entram na hora. Contatos fora do WhatsApp, já presentes ou com restrição de privacidade são listados em "Não adicionados" com o motivo.'
          )
        )
      ),
      el('div', { id: 'toastBar', class: 'toast-bar', role: 'status' }, el('span', { id: 'toastText' }))
    )
  );
  shadow.appendChild(wrapper);

  const $ = (id) => shadow.getElementById(id);

  let toastTimer = null;
  function showToast(msg) {
    $('toastText').textContent = msg;
    $('toastBar').classList.add('is-visible');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => $('toastBar').classList.remove('is-visible'), 3600);
  }

  function setDrawerOpen(open) {
    state.sidebarOpen = Boolean(open);
    const drawer = $('drawer');
    const toggleBtn = $('toggleBtn');
    const appRoot = document.getElementById('app');

    if (state.sidebarOpen) {
      drawer.classList.add('is-open');
      toggleBtn.style.display = 'none';
      if (appRoot && window.innerWidth >= 1024) {
        appRoot.style.transition = 'width 200ms ease';
        appRoot.style.width = 'calc(100% - 440px)';
      }
      runScan();
    } else {
      drawer.classList.remove('is-open');
      toggleBtn.style.display = 'inline-flex';
      if (appRoot) appRoot.style.width = '100%';
    }
  }

  function switchTab(tabName) {
    state.activeTab = tabName;
    shadow.querySelectorAll('.nav-tab').forEach((b) => b.classList.toggle('is-active', b.dataset.tab === tabName));
    shadow.querySelectorAll('.tab-panel').forEach((p) => p.classList.toggle('is-active', p.id === `panel-${tabName}`));
  }

  function renderConnection() {
    const status = getConnectionStatus();
    const dot = $('connDot');
    dot.classList.remove('is-online', 'is-warning');
    if (status.connected) dot.classList.add('is-online');
    else if (status.state === 'awaiting_login') dot.classList.add('is-warning');
    $('connText').textContent = status.label;
  }

  function renderGroups() {
    const q = state.groupSearch.trim().toLowerCase();
    const filtered = q ? state.groups.filter((g) => g.name.toLowerCase().includes(q)) : state.groups;
    const selectedCount = state.groups.filter((g) => g.selected).length;

    $('tabGroupsCount').textContent = String(state.groups.length);
    $('selectedGroupsBadge').textContent = String(selectedCount);
    $('scanDiagnostic').textContent = state.lastScanDiag;

    const sel = $('attachGroupSelect');
    const addSel = $('addTargetGroupSelect');
    const prevVal = sel.value;
    const prevAddVal = state.addTargetGroupId || addSel.value;
    sel.replaceChildren();
    addSel.replaceChildren();
    if (state.groups.length === 0) {
      const o = document.createElement('option');
      o.value = '';
      o.textContent = 'Nenhum grupo identificado ainda';
      sel.appendChild(o);
      const o2 = document.createElement('option');
      o2.value = '';
      o2.textContent = 'Busque os grupos na aba Grupos primeiro';
      addSel.appendChild(o2);
    } else {
      const defaultOpt = document.createElement('option');
      defaultOpt.value = '';
      defaultOpt.textContent = 'Escolha o grupo de destino...';
      addSel.appendChild(defaultOpt);

      state.groups.forEach((g) => {
        const o = document.createElement('option');
        o.value = g.id;
        o.textContent = g.name;
        sel.appendChild(o);

        const o2 = document.createElement('option');
        o2.value = g.id;
        o2.textContent = g.name;
        addSel.appendChild(o2);
      });
      if (prevVal) sel.value = prevVal;
      if (prevAddVal && state.groups.some((g) => g.id === prevAddVal)) {
        addSel.value = prevAddVal;
        state.addTargetGroupId = prevAddVal;
      }
    }

    const container = $('groupListContainer');
    container.replaceChildren();
    if (filtered.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'empty-state';
      empty.textContent =
        state.groups.length === 0
          ? 'Nenhum grupo identificado ainda. Clique em "Atualizar Grupos" ou "Varrer Lista" para buscar apenas os grupos.'
          : 'Nenhum grupo corresponde à busca.';
      container.appendChild(empty);
      return;
    }

    filtered.forEach((group) => {
      const row = document.createElement('div');
      row.className = `group-item${group.selected ? ' is-selected' : ''}`;

      const left = document.createElement('label');
      left.className = 'group-left';

      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = group.selected;
      cb.addEventListener('change', () => {
        group.selected = cb.checked;
        saveToStorage();
        renderGroups();
      });

      const badge = document.createElement('span');
      badge.className = 'group-badge';
      badge.textContent = 'GR';

      const info = document.createElement('div');
      info.className = 'group-info';

      const nameEl = document.createElement('div');
      nameEl.className = 'group-name';
      nameEl.textContent = group.name;
      nameEl.title = group.name;

      const withTel = (group.participants || []).filter((p) => Boolean(p.phone)).length;
      const savedOnly = (group.participants || []).filter((p) => !p.phone && p.name).length;
      const partText = typeof group.participantCount === 'number' ? `${group.participantCount} part.` : 'Part. não lidos';
      const telText = savedOnly > 0 ? `${withTel} tel. + ${savedOnly} salvo(s)` : `${withTel} tel.`;

      const subEl = document.createElement('div');
      subEl.className = 'group-sub';
      subEl.textContent = `${partText} · ${telText} · ${group.selected ? 'Selecionado' : 'Não sel.'}`;

      info.append(nameEl, subEl);
      left.append(cb, badge, info);

      const openBtn = document.createElement('button');
      openBtn.type = 'button';
      openBtn.className = 'btn btn-secondary btn-sm';
      openBtn.textContent = 'Abrir';
      openBtn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        const focusRes = focusGroupInWhatsApp(group.name);
        if (!focusRes.ok) {
          showToast(focusRes.error);
          return;
        }
        setTimeout(() => {
          openActiveGroupInfoDrawer();
          setTimeout(() => captureActiveGroup(true), 450);
        }, 350);
        showToast(`Abrindo "${group.name}" e Dados do Grupo...`);
      });

      row.append(left, openBtn);
      container.appendChild(row);
    });
  }

  function getFilteredContacts() {
    const q = state.contactSearch.trim().toLowerCase();
    return state.uniqueRecords.filter((rec) => {
      if (state.statusFilter === 'valid' && rec.status !== 'valid') return false;
      if (state.statusFilter === 'duplicates' && !rec.isDuplicate) return false;
      if (state.statusFilter === 'review' && rec.status !== 'review') return false;
      if (state.statusFilter === 'invalid' && rec.status !== 'invalid') return false;
      if (state.groupFilter !== 'ALL' && !rec.originGroups.includes(state.groupFilter)) return false;
      if (q) {
        const hitP = (rec.phone || '').toLowerCase().includes(q);
        const hitN = (rec.displayName || '').toLowerCase().includes(q);
        const hitG = rec.originGroups.some((g) => g.toLowerCase().includes(q));
        if (!hitP && !hitN && !hitG) return false;
      }
      return true;
    });
  }

  function renderResults() {
    $('metricGroups').textContent = String(state.selectedGroupsCount);
    $('metricProcessed').textContent = String(state.stats.totalProcessed);
    $('metricValid').textContent = String(state.stats.totalValid);
    $('metricUnique').textContent = String(state.uniqueRecords.length);
    $('metricDuplicates').textContent = String(state.stats.totalDuplicates);
    $('metricInvalid').textContent = String(state.stats.totalInvalid + state.stats.totalReview);
    $('metricExportSelected').textContent = String(state.uniqueRecords.filter((r) => r.selected).length);
    $('tabResultsCount').textContent = String(state.uniqueRecords.length);

    const gSel = $('groupFilterSelect');
    const prevG = state.groupFilter;
    gSel.replaceChildren();
    const allOpt = document.createElement('option');
    allOpt.value = 'ALL';
    allOpt.textContent = 'Todos os grupos';
    gSel.appendChild(allOpt);
    Array.from(new Set(state.uniqueRecords.flatMap((r) => r.originGroups))).forEach((gName) => {
      const o = document.createElement('option');
      o.value = gName;
      o.textContent = gName;
      gSel.appendChild(o);
    });
    gSel.value = prevG;

    const tbody = $('contactsTableBody');
    tbody.replaceChildren();
    const rows = getFilteredContacts();

    if (rows.length === 0) {
      const tr = document.createElement('tr');
      const td = document.createElement('td');
      td.colSpan = 5;
      td.style.textAlign = 'center';
      td.style.padding = '18px';
      td.style.color = '#64748B';
      td.textContent =
        state.uniqueRecords.length === 0
          ? 'Nenhum contato processado ainda. Selecione grupos e clique em PROCESSAR GRUPOS SELECIONADOS.'
          : 'Nenhum registro encontrado para os filtros.';
      tr.appendChild(td);
      tbody.appendChild(tr);
      return;
    }

    rows.forEach((rec) => {
      const tr = document.createElement('tr');

      const tdSel = document.createElement('td');
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = rec.selected;
      cb.addEventListener('change', () => {
        rec.selected = cb.checked;
        saveToStorage();
        renderResults();
      });
      tdSel.appendChild(cb);

      const tdPhone = document.createElement('td');
      const pDiv = document.createElement('div');
      pDiv.className = 'mono';
      pDiv.style.fontWeight = '600';
      pDiv.textContent = rec.phone;
      tdPhone.appendChild(pDiv);
      if (rec.displayName && rec.displayName !== 'Não informado') {
        const nDiv = document.createElement('div');
        nDiv.style.fontSize = '10.5px';
        nDiv.style.color = '#64748B';
        nDiv.textContent = rec.displayName;
        tdPhone.appendChild(nDiv);
      }

      const tdGroup = document.createElement('td');
      const gDiv = document.createElement('div');
      gDiv.textContent = rec.originGroups.join(', ');
      tdGroup.appendChild(gDiv);
      if (rec.duplicateCount > 0) {
        const dDiv = document.createElement('div');
        dDiv.style.fontSize = '10.5px';
        dDiv.style.color = '#B45309';
        dDiv.textContent = `${rec.occurrences}x (${rec.duplicateCount} dup.)`;
        tdGroup.appendChild(dDiv);
      }

      const tdStatus = document.createElement('td');
      const sSpan = document.createElement('span');
      sSpan.style.fontWeight = '600';
      sSpan.style.fontSize = '11px';
      sSpan.style.color = rec.status === 'valid' ? '#15803D' : rec.status === 'review' ? '#B45309' : '#B91C1C';
      sSpan.textContent = rec.statusLabel;
      sSpan.title = rec.reason;
      tdStatus.appendChild(sSpan);

      const tdRm = document.createElement('td');
      const rmBtn = document.createElement('button');
      rmBtn.type = 'button';
      rmBtn.className = 'btn btn-secondary btn-sm';
      rmBtn.style.padding = '2px 6px';
      rmBtn.textContent = '×';
      rmBtn.addEventListener('click', () => {
        state.uniqueRecords = state.uniqueRecords.filter((r) => r.id !== rec.id);
        state.allProcessedRecords = state.allProcessedRecords.filter((r) => r.dedupKey !== rec.dedupKey);
        saveToStorage();
        renderResults();
      });
      tdRm.appendChild(rmBtn);

      tr.append(tdSel, tdPhone, tdGroup, tdStatus, tdRm);
      tbody.appendChild(tr);
    });
  }

  function mergeDiscoveredGroupsStrict(incomingGroups, replaceWithVerifiedGroups = false) {
    const existingMap = new Map(state.groups.map((g) => [g.id, g]));
    if (replaceWithVerifiedGroups) {
      // Quando validado pela aba nativa "Grupos" do WhatsApp, remove antigos contatos individuais do cache
      const nextList = (incomingGroups || []).map((inc) => {
        const existing = existingMap.get(inc.id);
        return {
          id: inc.id,
          name: inc.name || existing?.name || 'Grupo sem nome',
          participantCount: typeof inc.participantCount === 'number' ? inc.participantCount : existing?.participantCount ?? null,
          selected: existing ? existing.selected : Boolean(inc.selected),
          participants: mergeParticipants(existing?.participants || [], inc.participants || []),
          lastSyncedAt: inc.lastSyncedAt || existing?.lastSyncedAt || null,
          _deepScanned: Boolean(existing?._deepScanned)
        };
      });
      state.groups = nextList;
      return;
    }
    mergeDiscoveredGroups(incomingGroups);
  }

  let isScanningGroups = false;

  async function scanGroupsUsingNativeFilter(autoScroll = false, silent = false) {
    if (isScanningGroups) return { ok: false, status: getConnectionStatus(), groups: [] };
    isScanningGroups = true;
    try {
      renderConnection();
      const status = getConnectionStatus();
      if (!status.connected) {
        state.lastScanDiag = status.label;
        renderGroups();
        if (!silent) showToast(status.label);
        return { ok: false, status, groups: [] };
      }

      let groupsFilterConfirmed = isWhatsAppGroupsFilterActive();
      let switchedToGroups = false;
      if (!groupsFilterConfirmed) {
        const tabBtn = findWhatsAppFilterButton(/^grupos?(?:\s*\d+)?$|^groups?(?:\s*\d+)?$/i);
        const beforeBg = tabBtn ? window.getComputedStyle(tabBtn).backgroundColor : '';
        const beforeCls = tabBtn ? String(tabBtn.className || '') : '';
        const tabClick = clickWhatsAppGroupsTab();
        if (tabClick.ok) {
          switchedToGroups = true;
          for (let w = 0; w < 8; w += 1) {
            await waitMs(160);
            if (isWhatsAppGroupsFilterActive()) {
              groupsFilterConfirmed = true;
              break;
            }
            if (tabBtn) {
              const afterBg = window.getComputedStyle(tabBtn).backgroundColor;
              const afterCls = String(tabBtn.className || '');
              if (afterBg !== beforeBg || afterCls !== beforeCls) {
                groupsFilterConfirmed = true;
                break;
              }
            }
          }
          await waitMs(220);
        }
      }

      const res = autoScroll
        ? await autoScrollAndScanGroups(groupsFilterConfirmed)
        : scanVisibleGroups(groupsFilterConfirmed);
      const verifiedByNativeTab = groupsFilterConfirmed || isWhatsAppGroupsFilterActive();

      if (switchedToGroups) {
        clickWhatsAppAllTab();
        await waitMs(140);
      }

      if (res.ok) {
        const shouldReplace = Boolean(autoScroll && verifiedByNativeTab && res.groups.length > 0);
        mergeDiscoveredGroupsStrict(res.groups, shouldReplace);
        state.lastScanDiag = `${state.groups.length} grupo(s) encontrado(s)${verifiedByNativeTab ? ' · Somente Grupos (WA)' : ''}`;
        saveToStorage();
        renderGroups();
        if (!silent) {
          showToast(`${state.groups.length} grupo(s) identificado(s) (apenas grupos).`);
        }
      }
      return res;
    } finally {
      isScanningGroups = false;
    }
  }

  function runScan(silent = false) {
    renderConnection();
    const res = scanVisibleGroups();
    if (res.ok) {
      mergeDiscoveredGroupsStrict(res.groups, false);
      state.lastScanDiag = `${state.groups.length} grupo(s) em sessão · ${res.groups.length} nesta leitura${res.groupsFilterActive ? ' · Aba Grupos' : ''}`;
      saveToStorage();
      renderGroups();
      if (!silent) {
        showToast(`${state.groups.length} grupo(s) identificado(s).`);
      }
    } else {
      state.lastScanDiag = res.status.label;
      renderGroups();
      if (!silent) showToast(res.status.label);
    }
    return res;
  }

  function captureActiveGroup(silent = false) {
    const active = readActiveGroupHeader();
    if (!active || !active.isGroup) {
      if (!silent) showToast('Abra um grupo no WhatsApp Web e exiba o painel "Dados do grupo".');
      return;
    }
    const id = createStableId(active.name);
    mergeDiscoveredGroups([
      {
        id,
        name: active.name,
        participantCount: active.participantCount,
        participants: active.participants,
        selected: true,
        lastSyncedAt: new Date().toISOString()
      }
    ]);
    const target = state.groups.find((g) => g.id === id);
    if (target) target.selected = true;
    saveToStorage();
    renderGroups();

    if (!silent) {
      const withPhone = (active.participants || []).filter((p) => Boolean(p.phone)).length;
      const savedOnly = (active.participants || []).filter((p) => !p.phone && p.name).length;
      showToast(`"${active.name}": ${withPhone} telefone(s)${savedOnly > 0 ? ` + ${savedOnly} salvo(s)` : ''}.`);
    }
  }

  // Ligação direta de todos os eventos dos botões (0ms, dentro do Shadow DOM)
  $('toggleBtn').addEventListener('click', () => {
    setDrawerOpen(true);
    scanGroupsUsingNativeFilter(true, true);
  });
  $('btnCloseDrawer').addEventListener('click', () => setDrawerOpen(false));
  $('btnRefreshHeader').addEventListener('click', async () => {
    $('btnRefreshHeader').disabled = true;
    try {
      await scanGroupsUsingNativeFilter(true, false);
    } finally {
      $('btnRefreshHeader').disabled = false;
    }
  });
  $('btnRefreshGroups').addEventListener('click', async () => {
    $('btnRefreshGroups').disabled = true;
    showToast('Buscando apenas grupos no WhatsApp Web...');
    try {
      await scanGroupsUsingNativeFilter(true, false);
    } finally {
      $('btnRefreshGroups').disabled = false;
    }
  });

  shadow.querySelectorAll('.nav-tab').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  $('btnFilterWaGroups').addEventListener('click', async () => {
    const res = clickWhatsAppGroupsTab();
    if (!res.ok) {
      showToast(res.error);
      return;
    }
    await waitMs(400);
    runScan(false);
  });

  $('btnAutoScrollGroups').addEventListener('click', async () => {
    $('btnAutoScrollGroups').disabled = true;
    showToast('Varrendo lista de grupos do WhatsApp Web...');
    try {
      await scanGroupsUsingNativeFilter(true, false);
    } finally {
      $('btnAutoScrollGroups').disabled = false;
    }
  });

  $('btnOpenGroupInfo').addEventListener('click', () => {
    const res = openActiveGroupInfoDrawer();
    if (res.ok) {
      setTimeout(() => captureActiveGroup(false), 450);
    } else {
      showToast(res.error);
    }
  });

  $('btnReadActiveGroup').addEventListener('click', async () => {
    const btn = $('btnReadActiveGroup');
    btn.disabled = true;
    showToast('Varrendo participantes visíveis do grupo aberto...');
    try {
      const res = await deepScanActiveGroupParticipants();
      if (!res.ok || !res.activeGroup) {
        showToast(res.error || 'Abra um grupo no WhatsApp Web primeiro.');
        return;
      }
      const active = res.activeGroup;
      const id = createStableId(active.name);
      mergeDiscoveredGroups([
        {
          id,
          name: active.name,
          participantCount: active.participantCount,
          participants: active.participants,
          selected: true,
          lastSyncedAt: new Date().toISOString()
        }
      ]);
      const target = state.groups.find((g) => g.id === id);
      if (target) target.selected = true;
      saveToStorage();
      renderGroups();

      const withPhone = (active.participants || []).filter((p) => Boolean(p.phone)).length;
      const savedOnly = (active.participants || []).filter((p) => !p.phone && p.name).length;
      showToast(`"${active.name}": ${withPhone} com telefone + ${savedOnly} salvo(s)/oculto(s) lido(s).`);
    } finally {
      btn.disabled = false;
    }
  });

  $('vcfUploadInput').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    const agendaMap = new Map();

    // Parser vCard (.vcf) + CSV simples
    if (/BEGIN:VCARD/i.test(text)) {
      const cards = text.split(/BEGIN:VCARD/i);
      cards.forEach((card) => {
        const fnMatch = card.match(/^FN[^:]*:(.+)$/im);
        const telMatches = card.match(/^TEL[^:]*:(.+)$/gim) || [];
        const name = fnMatch ? fnMatch[1].trim().toLowerCase() : '';
        if (!name || telMatches.length === 0) return;
        const rawTel = telMatches[0].split(':').slice(1).join(':').trim();
        if (rawTel) agendaMap.set(name, rawTel);
      });
    } else {
      text.split(/\r?\n/).forEach((line) => {
        const m = line.match(/(?:\+|00)?\s*\d[\d\s().-]{7,18}\d/);
        if (!m) return;
        const name = line.replace(m[0], '').replace(/[-–|;,"]+/g, ' ').trim().toLowerCase();
        if (name) agendaMap.set(name, m[0].trim());
      });
    }

    let matchedCount = 0;
    state.groups.forEach((g) => {
      (g.participants || []).forEach((p) => {
        if (!p.phone && p.name) {
          const foundTel = agendaMap.get(p.name.trim().toLowerCase());
          if (foundTel) {
            p.phone = foundTel;
            p.sourceType = 'local_agenda_match';
            matchedCount += 1;
          }
        }
      });
    });

    saveToStorage();
    renderGroups();
    showToast(`Agenda carregada (${agendaMap.size} contato(s)). ${matchedCount} membro(s) resolvido(s) nos grupos.`);
    e.target.value = '';
  });

  $('groupSearchInput').addEventListener('input', (e) => {
    state.groupSearch = e.target.value;
    renderGroups();
  });

  $('btnSelectAllGroups').addEventListener('click', () => {
    const q = state.groupSearch.trim().toLowerCase();
    state.groups.forEach((g) => {
      if (!q || g.name.toLowerCase().includes(q)) g.selected = true;
    });
    saveToStorage();
    renderGroups();
    showToast('Grupos selecionados.');
  });

  $('btnDeselectAllGroups').addEventListener('click', () => {
    state.groups.forEach((g) => {
      g.selected = false;
    });
    saveToStorage();
    renderGroups();
    showToast('Seleção removida.');
  });

  $('btnAttachContacts').addEventListener('click', () => {
    const gId = $('attachGroupSelect').value;
    const target = state.groups.find((g) => g.id === gId);
    if (!target) {
      showToast('Identifique um grupo primeiro.');
      return;
    }
    const lines = ($('attachContactsInput').value || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const parsed = [];
    lines.forEach((line) => {
      const m = line.match(/(?:\+|00)?\s*\d[\d\s().-]{7,18}\d/);
      if (!m) return;
      parsed.push({
        phone: m[0].trim(),
        name: line.replace(m[0], '').replace(/[-–|;,]+/g, ' ').trim(),
        sourceType: 'authorized_attachment'
      });
    });
    if (parsed.length === 0) {
      showToast('Nenhum telefone encontrado nas linhas.');
      return;
    }
    target.participants = mergeParticipants(target.participants, parsed);
    target.selected = true;
    $('attachContactsInput').value = '';
    saveToStorage();
    renderGroups();
    showToast(`${parsed.length} contato(s) vinculado(s) a "${target.name}".`);
  });

  $('btnProcessSelected').addEventListener('click', async () => {
    const selected = state.groups.filter((g) => g.selected);
    if (selected.length === 0) {
      showToast('Selecione ao menos um grupo antes de processar.');
      return;
    }

    const btn = $('btnProcessSelected');
    btn.disabled = true;
    const prevBtnLabel = btn.textContent;

    try {
      for (let i = 0; i < selected.length; i += 1) {
        const g = selected[i];
        const hasPhones = (g.participants || []).some((p) => Boolean(p.phone));
        if (g._deepScanned && hasPhones) continue;

        btn.textContent = `Extraindo (${i + 1}/${selected.length})...`;
        showToast(`Extraindo números (${i + 1}/${selected.length}): "${g.name}"...`);

        await closeParticipantsDialog();
        const focused = await focusGroupInWhatsAppAsync(g.name);
        if (focused.ok) {
          const scanRes = await deepScanActiveGroupParticipants();
          if (scanRes.ok && scanRes.activeGroup) {
            g.participants = mergeParticipants(g.participants || [], scanRes.activeGroup.participants || []);
            if (typeof scanRes.activeGroup.participantCount === 'number') {
              g.participantCount = scanRes.activeGroup.participantCount;
            }
            g._deepScanned = true;
            g.lastSyncedAt = new Date().toISOString();
          }
          await closeParticipantsDialog();
          saveToStorage();
          renderGroups();
        }
      }
    } finally {
      btn.disabled = false;
      btn.textContent = prevBtnLabel;
    }

    const rawQueue = [];
    let savedNoPhoneCount = 0;
    selected.forEach((g) => {
      (g.participants || []).forEach((p, idx) => {
        if (p.phone) {
          rawQueue.push({
            id: `${g.id}_${idx}`,
            name: p.name || '',
            phone: p.phone,
            groupId: g.id,
            groupName: g.name
          });
        } else if (p.name) {
          savedNoPhoneCount += 1;
        }
      });
    });

    const result = processAndDeduplicate(rawQueue);
    state.selectedGroupsCount = selected.length;
    state.uniqueRecords = result.uniqueRecords;
    state.allProcessedRecords = result.allProcessedRecords;
    state.stats = result.stats;
    state.groupFilter = 'ALL';
    saveToStorage();
    renderResults();
    switchTab('results');

    if (result.stats.totalProcessed === 0) {
      showToast(
        savedNoPhoneCount > 0
          ? `${savedNoPhoneCount} membro(s) salvo(s) sem número exibido pelo WhatsApp Web. Use Cruzar Agenda (.vcf/.csv) se precisar.`
          : 'Nenhum número visível encontrado nos grupos selecionados.'
      );
    } else {
      const savedNote = savedNoPhoneCount > 0 ? ` (${savedNoPhoneCount} salvo(s) sem tel. na tela)` : '';
      showToast(`Extraído: ${result.stats.totalUnique} número(s) único(s), ${result.stats.totalDuplicates} duplicado(s) removido(s)${savedNote}.`);
    }
  });

  $('btnClearResults').addEventListener('click', () => {
    state.selectedGroupsCount = 0;
    state.uniqueRecords = [];
    state.allProcessedRecords = [];
    state.stats = { totalProcessed: 0, totalValid: 0, totalUnique: 0, totalDuplicates: 0, totalInvalid: 0, totalReview: 0 };
    saveToStorage();
    renderResults();
    showToast('Resultados limpos.');
  });

  $('contactSearchInput').addEventListener('input', (e) => {
    state.contactSearch = e.target.value;
    renderResults();
  });
  $('statusFilterSelect').addEventListener('change', (e) => {
    state.statusFilter = e.target.value;
    renderResults();
  });
  $('groupFilterSelect').addEventListener('change', (e) => {
    state.groupFilter = e.target.value;
    renderResults();
  });

  $('btnSelectAllContacts').addEventListener('click', () => {
    const ids = new Set(getFilteredContacts().map((r) => r.id));
    state.uniqueRecords.forEach((r) => {
      if (ids.has(r.id)) r.selected = true;
    });
    saveToStorage();
    renderResults();
  });

  $('btnDeselectAllContacts').addEventListener('click', () => {
    state.uniqueRecords.forEach((r) => {
      r.selected = false;
    });
    saveToStorage();
    renderResults();
  });

  $('btnCopySelected').addEventListener('click', async () => {
    const sel = state.uniqueRecords.filter((r) => r.selected);
    if (sel.length === 0) {
      showToast('Selecione ao menos um contato para copiar.');
      return;
    }
    try {
      await navigator.clipboard.writeText(sel.map((r) => r.phone).join('\n'));
      showToast(`${sel.length} número(s) copiado(s).`);
    } catch {
      showToast('Erro ao copiar para área de transferência.');
    }
  });

  $('btnExportTxt').addEventListener('click', () => {
    if (state.uniqueRecords.length === 0) {
      showToast('Processe os grupos antes de exportar.');
      return;
    }
    const res = exportTxt(state.uniqueRecords, state.allProcessedRecords, $('txtModeSelect').value, state.groupFilter);
    showToast(`TXT exportado: ${res.count} (${res.filename}).`);
  });

  $('btnExportXlsxSimple').addEventListener('click', () => {
    const sel = state.uniqueRecords.filter((r) => r.selected);
    if (sel.length === 0) return showToast('Selecione contatos para exportar.');
    const res = exportXlsx(sel, 'simple');
    showToast(`XLSX simples baixado (${res.count} registros).`);
  });

  $('btnExportXlsxDetailed').addEventListener('click', () => {
    const sel = state.uniqueRecords.filter((r) => r.selected);
    if (sel.length === 0) return showToast('Selecione contatos para exportar.');
    const res = exportXlsx(sel, 'detailed');
    showToast(`XLSX detalhado baixado (${res.count} registros).`);
  });

  $('btnExportCsvSimple').addEventListener('click', () => {
    const sel = state.uniqueRecords.filter((r) => r.selected);
    if (sel.length === 0) return showToast('Selecione contatos para exportar.');
    const res = exportCsv(sel, 'simple');
    showToast(`CSV simples baixado (${res.count} registros).`);
  });

  $('btnExportCsvDetailed').addEventListener('click', () => {
    const sel = state.uniqueRecords.filter((r) => r.selected);
    if (sel.length === 0) return showToast('Selecione contatos para exportar.');
    const res = exportCsv(sel, 'detailed');
    showToast(`CSV detalhado baixado (${res.count} registros).`);
  });

  // =========================================================================
  // 5. ADIÇÃO AUTOMÁTICA DE CONTATOS VIA TXT EM GRUPO ESPECÍFICO
  // =========================================================================

  function parseTxtContactsForGroupAdd(rawText) {
    const lines = String(rawText || '')
      .split(/\r?\n/)
      .map((l) => cleanInvisibleUnicode(l))
      .filter(Boolean);

    const seen = new Set();
    const items = [];

    lines.forEach((line, idx) => {
      let rawPhone = extractPhoneCandidate(line);
      if (!rawPhone) {
        const fallbackDigits = line.match(/\d{8,15}/);
        if (fallbackDigits) rawPhone = fallbackDigits[0];
      }
      if (!rawPhone) return;

      const name = line
        .replace(rawPhone, '')
        .replace(/[-–|;,\t]+/g, ' ')
        .trim();
      const norm = normalizePhoneNumber(rawPhone);
      const key = norm.status !== 'invalid' && norm.normalized ? norm.normalized : `RAW::${rawPhone}`;
      if (seen.has(key)) return;
      seen.add(key);

      const digitsOnly = (norm.normalized || rawPhone).replace(/\D/g, '');
      items.push({
        id: `add_${idx}_${key}`,
        rawPhone,
        phone: norm.normalized || rawPhone,
        digits: digitsOnly,
        name: name || '',
        validForSearch: norm.status !== 'invalid',
        invalidReason: norm.status === 'invalid' ? norm.reason : ''
      });
    });

    return items;
  }

  function renderAddQueueSummary() {
    const items = parseTxtContactsForGroupAdd($('addTxtManualInput').value || '');
    state.addQueueItems = items;
    const validCount = items.filter((i) => i.validForSearch).length;
    const invalidCount = items.length - validCount;
    $('addParsedSummary').textContent =
      invalidCount > 0
        ? `${items.length} contato(s) (${validCount} válidos, ${invalidCount} inválidos)`
        : `${items.length} contato(s) pronto(s)`;
  }

  function renderAddReport() {
    const total = state.addReportItems.length;
    const addedCount = state.addReportItems.filter((r) => r.added).length;
    const invitedCount = state.addReportItems.filter((r) => !r.added && r.invited).length;
    const failedCount = total - addedCount - invitedCount;

    $('addMetricTotal').textContent = String(total);
    $('addMetricSuccess').textContent = String(addedCount);
    $('addMetricInvited').textContent = String(invitedCount);
    $('addMetricFailed').textContent = String(failedCount);

    const tbody = $('addReportTableBody');
    tbody.replaceChildren();

    const filtered = state.addReportItems.filter((r) => {
      if (state.addReportFilter === 'added') return r.added;
      if (state.addReportFilter === 'invited') return !r.added && r.invited;
      if (state.addReportFilter === 'failed') return !r.added && !r.invited;
      return true;
    });

    if (filtered.length === 0) {
      const tr = document.createElement('tr');
      const td = document.createElement('td');
      td.colSpan = 3;
      td.style.textAlign = 'center';
      td.style.padding = '16px';
      td.style.color = '#64748B';
      td.textContent =
        total === 0
          ? 'Importe um arquivo .txt, escolha o grupo e clique em Iniciar Adição Automática.'
          : 'Nenhum registro neste filtro.';
      tr.appendChild(td);
      tbody.appendChild(tr);
      return;
    }

    filtered.forEach((item) => {
      const tr = document.createElement('tr');

      const tdContact = document.createElement('td');
      const pDiv = document.createElement('div');
      pDiv.className = 'mono';
      pDiv.style.fontWeight = '600';
      pDiv.textContent = item.phone;
      tdContact.appendChild(pDiv);
      if (item.name) {
        const nDiv = document.createElement('div');
        nDiv.style.fontSize = '10.5px';
        nDiv.style.color = '#64748B';
        nDiv.textContent = item.name;
        tdContact.appendChild(nDiv);
      }

      const tdRes = document.createElement('td');
      const badge = document.createElement('span');
      badge.style.fontWeight = '700';
      badge.style.fontSize = '11px';
      badge.style.color = item.added ? '#15803D' : item.invited ? '#1D4ED8' : '#B91C1C';
      badge.textContent = item.added ? 'Adicionado' : item.invited ? 'Convite privado' : 'Não adicionado';
      tdRes.appendChild(badge);

      const tdReason = document.createElement('td');
      tdReason.style.fontSize = '11px';
      tdReason.style.color = '#475569';
      tdReason.textContent = item.reason;

      tr.append(tdContact, tdRes, tdReason);
      tbody.appendChild(tr);
    });
  }

  function findMainHeaderMenuButton() {
    const main = document.getElementById('main');
    if (!main) return null;
    const header = main.querySelector('header');
    if (!header) return null;

    const explicit =
      header.querySelector('[data-testid="conversation-menu-button"]') ||
      header.querySelector(
        '[data-icon*="menu"], [data-icon*="more"], [data-icon*="dots"], [data-icon*="ellipsis"]'
      )?.closest('button, [role="button"], [tabindex]') ||
      Array.from(header.querySelectorAll('button, [role="button"], [tabindex]')).find((b) => {
        const lbl = cleanInvisibleUnicode(b.getAttribute('aria-label') || b.getAttribute('title') || '');
        return /^(mais opções|opções|menu|more options|more)$/i.test(lbl);
      });
    if (explicit) return explicit;

    // Fallback visual: ícone de 3 pontinhos é sempre o botão mais à direita no cabeçalho do #main
    const hRect = header.getBoundingClientRect();
    const rightButtons = Array.from(header.querySelectorAll('button, [role="button"]')).filter((b) => {
      const r = b.getBoundingClientRect();
      if (r.width < 18 || r.width > 64 || r.height < 18 || r.height > 64) return false;
      if (r.left < hRect.left + hRect.width * 0.55) return false;
      const lbl = cleanInvisibleUnicode(b.getAttribute('aria-label') || b.getAttribute('title') || '');
      if (/pesquisar|search|chamada|vídeo|video|ligação|call|perfil|dados/i.test(lbl)) return false;
      return true;
    });
    if (rightButtons.length) {
      rightButtons.sort((a, b) => b.getBoundingClientRect().right - a.getBoundingClientRect().right);
      return rightButtons[0];
    }
    return null;
  }

  function findAddMemberInOpenMenu() {
    const menuItems = Array.from(
      document.querySelectorAll('[role="menuitem"], [role="menu"] [role="button"], [role="application"] li, [role="application"] [role="button"], ul li, div[role="button"], button')
    ).filter((el) => {
      if (el.closest('#wa-ge-host-root') || el.closest('#side') || el.closest('[role="dialog"]')) return false;
      const r = el.getBoundingClientRect();
      if (r.width < 80 || r.height < 24 || r.height > 68) return false;
      // Menu dropdown fica fora do rodapé e abaixo/perto do topo da conversa
      if (el.closest('#main > footer')) return false;
      return true;
    });

    const match = menuItems.find((el) => {
      const txt = cleanInvisibleUnicode(el.innerText || el.textContent || el.getAttribute('aria-label') || '').trim();
      if (!txt || /via link|convidar.*link|invite.*link|sair|limpar|exportar/i.test(txt)) return false;
      return /^(adicionar\s*(membros?|participantes?)|add\s*(members?|participants?))$/i.test(txt);
    });
    if (match) return match;

    // Fallback por ícone de adicionar pessoa ou texto exato dentro de dropdown flutuante
    const leaves = Array.from(document.querySelectorAll('span, div')).filter((el) => {
      if (el.closest('#wa-ge-host-root') || el.closest('#side') || el.closest('[role="dialog"]')) return false;
      if (el.children.length > 2) return false;
      const txt = cleanInvisibleUnicode(el.textContent || '').trim();
      return /^(adicionar\s*(membros?|participantes?)|add\s*(members?|participants?))$/i.test(txt);
    });
    for (const leaf of leaves) {
      const clickable = leaf.closest('[role="menuitem"], li, [role="button"], button, div[tabindex]') || leaf;
      const r = clickable.getBoundingClientRect();
      if (r.width >= 60 && r.height >= 24 && r.height <= 68 && clickable.closest('[role="menu"], [role="application"], ul, [data-animate-dropdown-content="true"]')) {
        return clickable;
      }
    }
    return null;
  }

  function findAddMemberTriggerInDrawer() {
    const searchRoots = [];
    const { containers } = getGroupInfoContainers();
    containers.forEach((c) => {
      if (c.getAttribute('role') !== 'dialog' && !searchRoots.includes(c)) {
        searchRoots.push(c);
      }
    });
    const main = document.getElementById('main');
    if (main && !searchRoots.includes(main)) searchRoots.push(main);
    const app = document.getElementById('app');
    if (app && !searchRoots.includes(app)) searchRoots.push(app);

    for (const root of searchRoots) {
      const icons = Array.from(
        root.querySelectorAll(
          '[data-icon*="add-user"], [data-icon*="person-add"], [data-icon*="participant-add"], [data-icon*="add-member"], [data-icon*="group-add"], [data-testid*="add-participant"], [data-testid*="add-member"]'
        )
      ).filter((el) => !el.closest('#side') && !el.closest('[role="dialog"]') && !el.closest('#wa-ge-host-root'));

      for (const ic of icons) {
        const clickable = ic.closest('[role="button"], [role="listitem"], button, div[tabindex]') || ic.parentElement;
        if (clickable && clickable.getBoundingClientRect().height > 10) return clickable;
      }

      const textEls = Array.from(root.querySelectorAll('span, div, button, [role="button"], [role="listitem"]')).filter((el) => {
        if (el.closest('#side') || el.closest('[role="dialog"]') || el.closest('#wa-ge-host-root')) return false;
        if (el.children.length > 3) return false;
        const t = cleanInvisibleUnicode(el.textContent || '');
        if (!t || /via link|convidar.*link|invite.*link/i.test(t)) return false;
        return /^(adicionar\s*(membros?|participantes?|pessoas?)|add\s*(members?|participants?|people?))$/i.test(t);
      });

      for (const match of textEls) {
        const clickable =
          match.closest('[role="button"], [role="listitem"], button, div[tabindex]') ||
          match.parentElement?.closest('[role="button"], [role="listitem"], button, div[tabindex]') ||
          match.parentElement;
        if (clickable && clickable.getBoundingClientRect().height >= 24) return clickable;
      }
    }
    return null;
  }

  function randInt(min, max) {
    return Math.floor(min + Math.random() * (max - min + 1));
  }

  async function humanPause(minMs, maxMs) {
    await waitMs(randInt(minMs, maxMs));
  }

  function sendBgMessage(payload) {
    return new Promise((resolve) => {
      try {
        if (typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
          chrome.runtime.sendMessage(payload, (res) => {
            if (chrome.runtime.lastError) {
              resolve({ ok: false, error: chrome.runtime.lastError.message });
              return;
            }
            resolve(res || { ok: false });
          });
          return;
        }
      } catch {
        // runtime indisponível
      }
      resolve({ ok: false, unavailable: true });
    });
  }

  async function attachCdpSession() {
    const res = await sendBgMessage({ type: 'CDP_ATTACH' });
    state.cdpActive = Boolean(res && res.ok);
    return state.cdpActive;
  }

  async function detachCdpSession() {
    if (!state.cdpActive) return;
    state.cdpActive = false;
    await sendBgMessage({ type: 'CDP_DETACH' });
  }

  async function pressHumanEscape() {
    if (state.cdpActive) {
      const res = await sendBgMessage({ type: 'CDP_PRESS_ESCAPE' });
      if (res && res.ok) return;
      if (res && res.detached) state.cdpActive = false;
    }
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true }));
    await waitMs(randInt(35, 75));
    document.dispatchEvent(new KeyboardEvent('keyup', { key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true }));
  }

  function computeHumanTapPoint(el, pointOverride = null) {
    const rect = el.getBoundingClientRect();
    let x;
    let y;
    if (pointOverride) {
      x = pointOverride.x;
      y = pointOverride.y;
    } else {
      const marginX = Math.min(8, rect.width * 0.22);
      const marginY = Math.min(6, rect.height * 0.22);
      const minX = rect.left + marginX;
      const maxX = Math.max(minX, rect.right - marginX);
      const minY = rect.top + marginY;
      const maxY = Math.max(minY, rect.bottom - marginY);
      x = minX + Math.random() * (maxX - minX);
      y = minY + Math.random() * (maxY - minY);
    }
    return {
      x: Math.max(2, Math.min(window.innerWidth - 2, Math.round(x))),
      y: Math.max(2, Math.min(window.innerHeight - 2, Math.round(y)))
    };
  }

  async function simulateHumanTap(el, pointOverride = null) {
    if (!el) return;
    try {
      el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
    } catch {
      // ignore
    }
    await waitMs(randInt(45, 95));

    const pt = computeHumanTapPoint(el, pointOverride);

    if (state.cdpActive) {
      const cdpRes = await sendBgMessage({ type: 'CDP_HUMAN_TAP', x: pt.x, y: pt.y });
      if (cdpRes && cdpRes.ok) {
        return;
      }
      if (cdpRes && cdpRes.detached) {
        state.cdpActive = false;
      }
    }

    // Fallback DOM realista com sequência de toque/ponteiro e tempo humano de pressão
    const common = {
      bubbles: true,
      cancelable: true,
      view: window,
      clientX: pt.x,
      clientY: pt.y,
      button: 0,
      buttons: 1
    };

    try {
      if (typeof window.PointerEvent === 'function') {
        el.dispatchEvent(new PointerEvent('pointerover', { ...common, pointerType: 'touch', isPrimary: true }));
        el.dispatchEvent(new PointerEvent('pointerenter', { ...common, bubbles: false, pointerType: 'touch', isPrimary: true }));
      }
    } catch {
      // ignore
    }
    el.dispatchEvent(new MouseEvent('mouseover', common));
    await waitMs(randInt(24, 58));

    let touchObj = null;
    try {
      if (typeof window.Touch === 'function' && typeof window.TouchEvent === 'function') {
        touchObj = new window.Touch({
          identifier: Date.now() % 100000,
          target: el,
          clientX: pt.x,
          clientY: pt.y,
          radiusX: 7,
          radiusY: 7,
          force: 0.72
        });
        el.dispatchEvent(
          new window.TouchEvent('touchstart', {
            bubbles: true,
            cancelable: true,
            view: window,
            touches: [touchObj],
            targetTouches: [touchObj],
            changedTouches: [touchObj]
          })
        );
      }
    } catch {
      touchObj = null;
    }

    try {
      if (typeof window.PointerEvent === 'function') {
        el.dispatchEvent(new PointerEvent('pointerdown', { ...common, pointerType: 'touch', isPrimary: true }));
      }
    } catch {
      // ignore
    }
    el.dispatchEvent(new MouseEvent('mousedown', common));

    // Tempo realista de toque humano antes de soltar
    await waitMs(randInt(62, 128));

    try {
      if (touchObj && typeof window.TouchEvent === 'function') {
        el.dispatchEvent(
          new window.TouchEvent('touchend', {
            bubbles: true,
            cancelable: true,
            view: window,
            touches: [],
            targetTouches: [],
            changedTouches: [touchObj]
          })
        );
      }
    } catch {
      // ignore
    }

    try {
      if (typeof window.PointerEvent === 'function') {
        el.dispatchEvent(new PointerEvent('pointerup', { ...common, buttons: 0, pointerType: 'touch', isPrimary: true }));
      }
    } catch {
      // ignore
    }
    el.dispatchEvent(new MouseEvent('mouseup', { ...common, buttons: 0 }));

    if (typeof el.click === 'function') {
      el.click();
    } else {
      el.dispatchEvent(new MouseEvent('click', { ...common, buttons: 0 }));
    }
  }

  async function openAddMemberModal(targetGroupName) {
    let existingDialog = document.querySelector('[role="dialog"]');
    if (existingDialog && existingDialog.querySelector('input:not([type="checkbox"]), [contenteditable="true"]')) {
      return { ok: true, dialog: existingDialog };
    }

    if (targetGroupName && getActiveMainChatTitle() !== targetGroupName) {
      await focusGroupInWhatsAppAsync(targetGroupName);
      await humanPause(280, 520);
    }

    // 1. Fluxo principal: clica nos 3 pontinhos (⋮) do cabeçalho e escolhe "Adicionar membro"
    let trigger = findAddMemberInOpenMenu();
    if (!trigger) {
      const menuBtn = findMainHeaderMenuButton();
      if (menuBtn) {
        await simulateHumanTap(menuBtn);
        for (let m = 0; m < 14; m += 1) {
          await waitMs(130);
          trigger = findAddMemberInOpenMenu();
          if (trigger) break;
        }
      }
    }

    // 2. Fallback: caso não esteja no menu de 3 pontinhos, procura no painel Dados do Grupo
    if (!trigger) {
      await pressHumanEscape();
      await humanPause(150, 260);
      trigger = findAddMemberTriggerInDrawer();
      if (!trigger) {
        const hasSideDrawer = getGroupInfoContainers().containers.some((c) => c.getAttribute('role') !== 'dialog');
        if (!hasSideDrawer) {
          openActiveGroupInfoDrawer();
          await waitMs(600);
        }
        trigger = findAddMemberTriggerInDrawer();
      }
      if (!trigger) {
        const drawer = getGroupInfoContainers().containers.find((c) => c.getAttribute('role') !== 'dialog');
        const scroller = findScrollableElement(drawer);
        if (scroller) {
          for (const topPos of [0, 380, 760]) {
            scroller.scrollTop = topPos;
            await waitMs(220);
            trigger = findAddMemberTriggerInDrawer();
            if (trigger) break;
          }
        }
      }
    }

    if (!trigger) {
      return {
        ok: false,
        reason: 'Opção "Adicionar membro" não encontrada nos 3 pontinhos nem nos Dados do grupo (verifique se você é administrador).'
      };
    }

    await humanPause(160, 340);
    await simulateHumanTap(trigger);

    for (let i = 0; i < 18; i += 1) {
      await waitMs(150);
      existingDialog = document.querySelector('[role="dialog"]');
      if (existingDialog && existingDialog.querySelector('input:not([type="checkbox"]), [contenteditable="true"]')) {
        await humanPause(180, 360);
        return { ok: true, dialog: existingDialog };
      }
    }

    return { ok: false, reason: 'Janela "Adicionar membro" não abriu após tocar na opção.' };
  }

  function readInputValueSafe(inputEl) {
    if (!inputEl) return '';
    if (inputEl.tagName === 'INPUT' || inputEl.tagName === 'TEXTAREA') {
      return cleanInvisibleUnicode(inputEl.value || '');
    }
    return cleanInvisibleUnicode(inputEl.textContent || '');
  }

  async function typeHumanlyInSearchModal(inputEl, text) {
    if (!inputEl) return;
    await simulateHumanTap(inputEl);
    inputEl.focus();
    await waitMs(randInt(70, 150));

    if (state.cdpActive) {
      const cdpRes = await sendBgMessage({ type: 'CDP_HUMAN_TYPE', text, clearFirst: true });
      if (cdpRes && cdpRes.ok) {
        await waitMs(randInt(110, 210));
        const currentDigits = readInputValueSafe(inputEl).replace(/\D/g, '');
        const expectedDigits = String(text || '').replace(/\D/g, '');
        if (!expectedDigits || currentDigits.endsWith(expectedDigits.slice(-8))) {
          return;
        }
      } else if (cdpRes && cdpRes.detached) {
        state.cdpActive = false;
      }
    }

    // Fallback DOM: digita caractere por caractere em ritmo humano
    if (inputEl.tagName === 'INPUT' || inputEl.tagName === 'TEXTAREA') {
      const proto = inputEl.tagName === 'INPUT' ? window.HTMLInputElement.prototype : window.HTMLTextAreaElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
      if (setter) {
        setter.call(inputEl, '');
        inputEl.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'deleteContentBackward', data: null }));
      } else {
        inputEl.value = '';
      }
      await waitMs(randInt(50, 110));

      let acc = '';
      for (const ch of Array.from(String(text || ''))) {
        acc += ch;
        inputEl.dispatchEvent(new KeyboardEvent('keydown', { key: ch, bubbles: true, cancelable: true }));
        if (setter) setter.call(inputEl, acc);
        else inputEl.value = acc;
        inputEl.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: ch }));
        inputEl.dispatchEvent(new KeyboardEvent('keyup', { key: ch, bubbles: true }));
        await waitMs(randInt(45, 112));
      }
      inputEl.dispatchEvent(new Event('change', { bubbles: true }));
      return;
    }

    // Lexical / contenteditable div
    try {
      const range = document.createRange();
      range.selectNodeContents(inputEl);
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
      document.execCommand('selectAll', false, null);
      document.execCommand('delete', false, null);
      await waitMs(randInt(50, 110));

      for (const ch of Array.from(String(text || ''))) {
        inputEl.dispatchEvent(new KeyboardEvent('keydown', { key: ch, bubbles: true, cancelable: true }));
        document.execCommand('insertText', false, ch);
        inputEl.dispatchEvent(new KeyboardEvent('keyup', { key: ch, bubbles: true }));
        await waitMs(randInt(45, 112));
      }
    } catch {
      inputEl.textContent = text;
    }

    if (readInputValueSafe(inputEl) !== cleanInvisibleUnicode(text)) {
      inputEl.textContent = text;
      inputEl.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }));
    }
  }

  function getTopMostDialog(excludeEl = null) {
    const dialogs = Array.from(document.querySelectorAll('[role="dialog"]')).filter((d) => {
      if (d === excludeEl) return false;
      const r = d.getBoundingClientRect();
      return r.width > 60 && r.height > 60;
    });
    return dialogs.length ? dialogs[dialogs.length - 1] : null;
  }

  function resolveInteractiveContactRow(startEl, dialog) {
    if (!startEl || !dialog) return null;
    const interactiveSelector =
      '[role="listitem"], [role="row"], [role="option"], [role="button"], label, [data-testid="cell-frame-container"], div[tabindex="0"], div[tabindex="-1"]';

    const directInteractive = startEl.closest(interactiveSelector);
    if (directInteractive && dialog.contains(directInteractive) && directInteractive !== dialog) {
      const dr = directInteractive.getBoundingClientRect();
      if (dr.height >= 42 && dr.height <= 155 && dr.width >= 180) {
        // Se um wrapper pai até 3 níveis contiver o checkbox ausente dentro da altura de linha, prefira-o
        if (!directInteractive.querySelector('input[type="checkbox"], [role="checkbox"], [aria-checked]')) {
          let cursor = directInteractive.parentElement;
          for (let i = 0; i < 3 && cursor && cursor !== dialog; i += 1) {
            const pr = cursor.getBoundingClientRect();
            if (pr.height > 145) break;
            if (
              pr.height >= 42 &&
              pr.width >= 180 &&
              cursor.querySelector('input[type="checkbox"], [role="checkbox"], [aria-checked]')
            ) {
              return cursor;
            }
            cursor = cursor.parentElement;
          }
        }
        return directInteractive;
      }
    }

    let cur = startEl;
    let bestRow = null;
    for (let d = 0; d < 8 && cur && cur !== dialog; d += 1) {
      const r = cur.getBoundingClientRect();
      if (r.height >= 44 && r.height <= 145 && r.width >= 180) {
        bestRow = cur;
        if (
          cur.matches(interactiveSelector) ||
          cur.querySelector('input[type="checkbox"], [role="checkbox"], [aria-checked]')
        ) {
          return cur;
        }
      }
      cur = cur.parentElement;
    }
    return bestRow;
  }

  function findRowCheckboxTarget(row) {
    if (!row) return null;
    const direct = row.querySelector('input[type="checkbox"], [role="checkbox"], [aria-checked]');
    if (direct) {
      const dr = direct.getBoundingClientRect();
      if (dr.width >= 8 && dr.height >= 8) return direct;
      // Input oculto (0x0 / sr-only): retorna o label ou container pai visível do checkbox
      const lbl = direct.closest('label');
      if (lbl && lbl.getBoundingClientRect().width >= 12) return lbl;
      if (direct.parentElement && direct.parentElement !== row && direct.parentElement.getBoundingClientRect().width >= 12) {
        return direct.parentElement;
      }
      return direct;
    }
    // Procura um quadrinho/ícone clicável na metade esquerda da linha
    const rowRect = row.getBoundingClientRect();
    const leftControls = Array.from(row.querySelectorAll('div, span, button, label')).filter((el) => {
      const r = el.getBoundingClientRect();
      return (
        r.width >= 14 &&
        r.width <= 44 &&
        r.height >= 14 &&
        r.height <= 44 &&
        r.left <= rowRect.left + 72 &&
        (el.querySelector('svg') || el.getAttribute('role') === 'button' || el.tagName === 'LABEL')
      );
    });
    return leftControls[0] || null;
  }

  function findSelectableRowInAddDialog(dialog, expectedDigits = '') {
    if (!dialog) return { state: 'none', row: null, checkbox: null, rawCheckbox: null };
    const dialogText = cleanInvisibleUnicode(dialog.innerText || '');
    const tailDigits = expectedDigits.slice(-8);

    const isIgnoredDialogLine = (txt) => {
      if (!txt) return true;
      if (/^(fechar|close|confirmar|confirm|ok|cancelar|cancel)$/i.test(txt)) return true;
      if (/^(adicionar membro|adicionar membros|mudar permissões do grupo|não está na sua lista de contatos)$/i.test(txt)) return true;
      if (/convidar.*link|invite.*link|via link|adicionar.*via link|nenhum resultado|no results|mudar permissões/i.test(txt)) return true;
      return false;
    };

    const isChipElement = (el) => {
      if (!el) return false;
      const r = el.getBoundingClientRect();
      if (r.height > 0 && r.height < 42) return true;
      const closeIc = el.querySelector('[data-icon="x"], [data-icon="x-alt"], [data-icon*="close"], [data-icon*="cancel"]');
      if (closeIc && r.height < 52) return true;
      return false;
    };

    // 1. Prioriza encontrar a linha que corresponde aos últimos 8 dígitos do número buscado
    if (tailDigits.length >= 8) {
      const spans = Array.from(dialog.querySelectorAll('span[title], span[dir="auto"], span, div')).filter((sp) => {
        if (sp.closest('[contenteditable="true"]') || sp.closest('input')) return false;
        if (sp.children.length > 2) return false;
        return true;
      });
      for (const sp of spans) {
        const spDigits = (sp.getAttribute('title') || sp.textContent || '').replace(/\D/g, '');
        if (!spDigits.includes(tailDigits)) continue;

        // Ignora o chip pequeno selecionado no topo
        const maybeChip = sp.closest('div[role="button"], button, span')?.parentElement || sp.parentElement;
        if (isChipElement(sp.closest('div')) || (maybeChip && isChipElement(maybeChip))) {
          const spTop = sp.getBoundingClientRect().top;
          const dialogTop = dialog.getBoundingClientRect().top;
          if (spTop - dialogTop < 175 && sp.closest('div')?.querySelector('svg, button')) {
            const rowCandidate = resolveInteractiveContactRow(sp, dialog);
            if (!rowCandidate || rowCandidate.getBoundingClientRect().height < 44) continue;
          }
        }

        const rowBox = resolveInteractiveContactRow(sp, dialog);
        if (!rowBox || rowBox === dialog) continue;
        const txt = cleanInvisibleUnicode(rowBox.innerText || '');
        if (isIgnoredDialogLine(txt)) continue;
        if (rowBox.querySelector('input[type="text"], input[type="search"], [contenteditable="true"]')) continue;

        if (/já adicionado|já está no grupo|already added|already in/i.test(txt)) {
          return { state: 'already_in_group', row: rowBox, checkbox: null, rawCheckbox: null };
        }
        const rawCb = rowBox.querySelector('input[type="checkbox"], [role="checkbox"], [aria-checked]');
        const cbTarget = findRowCheckboxTarget(rowBox);
        return { state: 'selectable', row: rowBox, checkbox: cbTarget, rawCheckbox: rawCb };
      }
    }

    // 2. Fallback por linhas com checkbox ([role="checkbox"] / input[type="checkbox"] / [aria-checked])
    const checkboxes = Array.from(dialog.querySelectorAll('input[type="checkbox"], [role="checkbox"], [aria-checked]'));
    for (const cb of checkboxes) {
      const rowBox = resolveInteractiveContactRow(cb, dialog) || cb.parentElement;
      if (!rowBox || rowBox === dialog) continue;
      const r = rowBox.getBoundingClientRect();
      if (r.height < 42 || r.width < 160) continue;
      const txt = cleanInvisibleUnicode(rowBox.innerText || '');
      if (isIgnoredDialogLine(txt)) continue;
      if (rowBox.querySelector('input[type="text"], input[type="search"], [contenteditable="true"]')) continue;
      if (/já adicionado|já está no grupo|already added|already in/i.test(txt)) {
        return { state: 'already_in_group', row: rowBox, checkbox: cb, rawCheckbox: cb };
      }
      return { state: 'selectable', row: rowBox, checkbox: findRowCheckboxTarget(rowBox) || cb, rawCheckbox: cb };
    }

    // 3. Fallback por role="listitem" / role="row" / div[tabindex] excluindo botões e cabeçalho
    const rawRows = Array.from(
      dialog.querySelectorAll('[role="listitem"], [role="row"], [role="option"], [data-testid="cell-frame-container"], div[tabindex="-1"], div[tabindex="0"]')
    );
    const rowSet = new Set(rawRows);
    const candidateRows = rawRows.filter((el) => {
      if (el.closest('header')) return false;
      if (el.querySelector('input[type="text"], input[type="search"], [contenteditable="true"]')) return false;
      const txt = cleanInvisibleUnicode(el.innerText || el.getAttribute('aria-label') || '');
      if (isIgnoredDialogLine(txt)) return false;
      if (el.querySelector('[data-icon="x"], [data-icon="back"], [data-icon*="checkmark"], [data-icon*="send"], [data-icon="link"]')) return false;
      let parent = el.parentElement;
      while (parent && parent !== dialog) {
        if (rowSet.has(parent)) return false;
        parent = parent.parentElement;
      }
      const rect = el.getBoundingClientRect();
      return rect.height >= 44 && rect.height <= 145 && rect.width >= 180;
    });

    for (const row of candidateRows) {
      const txt = cleanInvisibleUnicode(row.innerText || '');
      if (/já adicionado|já está no grupo|already added|already in/i.test(txt)) {
        return { state: 'already_in_group', row, checkbox: null, rawCheckbox: null };
      }
      const rawCb = row.querySelector('input[type="checkbox"], [role="checkbox"], [aria-checked]');
      return { state: 'selectable', row, checkbox: findRowCheckboxTarget(row) || rawCb, rawCheckbox: rawCb };
    }

    if (/nenhum resultado|não encontrado|no results|no contacts found/i.test(dialogText)) {
      return { state: 'not_found', row: null, checkbox: null, rawCheckbox: null };
    }

    return { state: 'none', row: null, checkbox: null, rawCheckbox: null };
  }

  function isContactSelectedInAddDialog(dialog, row, checkbox, rawCheckbox, expectedDigits = '', hadConfirmBefore = true) {
    const tailDigits = expectedDigits.slice(-8);
    if (rawCheckbox) {
      if (rawCheckbox.checked === true) return true;
      if (rawCheckbox.getAttribute('aria-checked') === 'true') return true;
    }
    if (checkbox) {
      if (checkbox.checked === true) return true;
      if (checkbox.getAttribute('aria-checked') === 'true') return true;
    }
    if (row) {
      if (row.getAttribute('aria-selected') === 'true' || row.getAttribute('aria-checked') === 'true') return true;
      if (row.querySelector('input:checked, [aria-checked="true"], [data-icon*="checkbox"][data-icon*="check"]')) return true;
    }

    // Se o botão "Adicionar membro" NÃO existia/habilitava antes do clique e agora habilitou, foi selecionado
    if (!hadConfirmBefore && findConfirmButtonInDialog(dialog)) {
      return true;
    }

    // Verifica se apareceu o chip do contato acima da linha do resultado
    if (tailDigits.length >= 8 && row) {
      const rowTop = row.getBoundingClientRect().top;
      const dialogTop = dialog.getBoundingClientRect().top;
      const chipMatch = Array.from(dialog.querySelectorAll('button, [role="button"], div, span')).some((el) => {
        if (el.closest('[contenteditable="true"]') || el.closest('input')) return false;
        const r = el.getBoundingClientRect();
        if (r.height < 18 || r.height > 44 || r.top <= dialogTop + 40 || r.bottom > rowTop + 4) return false;
        const digits = (el.textContent || '').replace(/\D/g, '');
        return digits.includes(tailDigits) && Boolean(el.querySelector('svg, button, [role="button"]'));
      });
      if (chipMatch) return true;
    }

    return false;
  }

  function findConfirmButtonInDialog(dialog) {
    if (!dialog) return null;
    const buttons = Array.from(dialog.querySelectorAll('button, [role="button"]'));
    const textBtn = buttons.find((b) => {
      if (b.disabled || b.getAttribute('aria-disabled') === 'true') return false;
      const r = b.getBoundingClientRect();
      if (r.width < 20 || r.height < 20) return false;
      const label = cleanInvisibleUnicode(b.textContent || b.getAttribute('aria-label') || '');
      return /^(adicionar membro|adicionar membros|adicionar|confirmar|ok|concluir|confirm|add member|add|done|continuar|próximo|next)$/i.test(
        label
      );
    });
    if (textBtn) return textBtn;

    const byIcon = dialog.querySelector('[data-icon*="checkmark"], [data-icon*="send"]');
    if (byIcon) {
      const btn = byIcon.closest('button, [role="button"]') || byIcon;
      const r = btn.getBoundingClientRect();
      if (r.width >= 20 && r.height >= 20 && !btn.disabled && btn.getAttribute('aria-disabled') !== 'true') return btn;
    }
    return null;
  }

  function findInviteScreenContainer(excludeDialog = null) {
    const dialogs = Array.from(document.querySelectorAll('[role="dialog"]')).filter((d) => {
      const r = d.getBoundingClientRect();
      return r.width > 80 && r.height > 80;
    });
    for (let i = dialogs.length - 1; i >= 0; i -= 1) {
      const d = dialogs[i];
      const t = cleanInvisibleUnicode(d.innerText || '');
      if (/não foi possível adicionar|couldn't add/i.test(t)) continue;
      if (/enviar convite|convite para participar|send invite/i.test(t)) return d;
      if (d !== excludeDialog) return d;
    }

    // Fallback caso "Enviar convite para..." seja renderizado sem role="dialog"
    const headers = Array.from(document.querySelectorAll('h1, h2, header, span, div')).filter((el) => {
      if (el.closest('#wa-ge-host-root') || el.closest('#side') || el.children.length > 2) return false;
      const t = cleanInvisibleUnicode(el.textContent || '').trim();
      return /^(enviar convite para\.{0,3}|send invite to\.{0,3})$/i.test(t);
    });
    for (const h of headers) {
      let cur = h.parentElement;
      for (let d = 0; d < 8 && cur && cur !== document.body; d += 1) {
        const r = cur.getBoundingClientRect();
        if (r.width >= 260 && r.height >= 240 && r.width <= window.innerWidth * 0.9 && cur.querySelector('svg')) {
          return cur;
        }
        cur = cur.parentElement;
      }
    }
    return null;
  }

  function findPrivateInviteTriggerInModal(dialog) {
    if (!dialog) return null;
    const candidates = Array.from(dialog.querySelectorAll('button, [role="button"], [tabindex], a'));
    const byBtn = candidates.find((b) => {
      if (b.disabled || b.getAttribute('aria-disabled') === 'true') return false;
      const r = b.getBoundingClientRect();
      if (r.width < 20 || r.height < 20) return false;
      const lbl = cleanInvisibleUnicode(b.textContent || b.getAttribute('aria-label') || '').trim();
      if (/cancelar|fechar|link|email|e-mail/i.test(lbl)) return false;
      return /^(convidar(?:\s+para(?:\s+o)?\s+grupo)?|enviar\s+convite|invite(?:\s+to\s+group)?|send\s+invite)$/i.test(lbl);
    });
    if (byBtn) return byBtn;

    // Fallback: procura span/div com o texto "Convidar para grupo" e sobe até o botão pai
    const textLeaves = Array.from(dialog.querySelectorAll('span, div')).filter((el) => {
      if (el.children.length > 2) return false;
      const lbl = cleanInvisibleUnicode(el.textContent || '').trim();
      if (!lbl || /cancelar|fechar|link|email|e-mail/i.test(lbl)) return false;
      return /^convidar(?:\s+para(?:\s+o)?\s+grupo)?$|^invite(?:\s+to\s+group)?$/i.test(lbl);
    });
    for (const leaf of textLeaves) {
      const clickable = leaf.closest('button, [role="button"], [tabindex]') || leaf;
      const r = clickable.getBoundingClientRect();
      if (r.width >= 20 && r.height >= 20 && !clickable.disabled && clickable.getAttribute('aria-disabled') !== 'true') {
        return clickable;
      }
    }
    return null;
  }

  function findSendButtonInInviteModal(inviteScreen) {
    if (!inviteScreen) return null;
    const iconEl = inviteScreen.querySelector(
      '[data-icon*="send"], [data-testid="send"], [data-icon="wds-ic-send-filled"], [aria-label="Enviar"], [aria-label="Send"]'
    );
    if (iconEl) {
      const btn = iconEl.closest('button, [role="button"], [tabindex]') || iconEl;
      const lbl = cleanInvisibleUnicode(btn.getAttribute('aria-label') || '');
      if (
        !/fechar|close|cancelar|cancel|voltar|back|emoji|smiley/i.test(lbl) &&
        !btn.disabled &&
        btn.getAttribute('aria-disabled') !== 'true'
      ) {
        const r = btn.getBoundingClientRect();
        if (r.width >= 20 && r.height >= 20) return btn;
      }
    }

    const textBtn = Array.from(inviteScreen.querySelectorAll('button, [role="button"], [tabindex]')).find((b) => {
      if (b.disabled || b.getAttribute('aria-disabled') === 'true') return false;
      const lbl = cleanInvisibleUnicode(b.getAttribute('aria-label') || b.textContent || '').trim();
      if (/fechar|close|cancelar|cancel|emoji|smiley/i.test(lbl)) return false;
      return /^(enviar convite|enviar|send invite|send)$/i.test(lbl);
    });
    if (textBtn) return textBtn;

    // Fallback visual: botão circular verde no canto inferior direito do modal "Enviar convite para..."
    const dRect = inviteScreen.getBoundingClientRect();
    const visualCandidates = Array.from(inviteScreen.querySelectorAll('button, [role="button"], [tabindex], div')).filter((b) => {
      if (b.disabled || b.getAttribute('aria-disabled') === 'true') return false;
      if (b.closest('[contenteditable="true"]') || b.querySelector('[data-icon*="emoji"], [data-icon*="smiley"]')) return false;
      const r = b.getBoundingClientRect();
      return (
        r.width >= 36 &&
        r.width <= 84 &&
        r.height >= 36 &&
        r.height <= 84 &&
        r.right >= dRect.right - 130 &&
        r.bottom >= dRect.bottom - 130 &&
        r.top >= dRect.top + dRect.height * 0.58 &&
        b.querySelector('svg')
      );
    });
    if (visualCandidates.length) {
      visualCandidates.sort((a, b) => b.getBoundingClientRect().bottom - a.getBoundingClientRect().bottom);
      return visualCandidates[0];
    }
    return null;
  }

  async function trySendPrivateInviteInModal(dialog) {
    let inviteTrigger = null;
    for (let t = 0; t < 6; t += 1) {
      inviteTrigger = findPrivateInviteTriggerInModal(dialog);
      if (inviteTrigger) break;
      await waitMs(150);
    }
    if (!inviteTrigger) return false;

    await humanPause(280, 560);
    await simulateHumanTap(inviteTrigger);
    await humanPause(340, 620);

    // Aguarda a tela "Enviar convite para..." abrir e toca no botão circular verde de envio
    for (let s = 0; s < 25; s += 1) {
      const inviteScreen = findInviteScreenContainer(dialog);
      if (inviteScreen) {
        const sendBtn = findSendButtonInInviteModal(inviteScreen);
        if (sendBtn) {
          await humanPause(300, 620);
          await simulateHumanTap(sendBtn);
          // Aguarda o envio ser concluído e o modal fechar
          for (let f = 0; f < 10; f += 1) {
            await waitMs(200);
            if (!findInviteScreenContainer()) break;
          }
          await humanPause(260, 480);
          return true;
        }
      }
      await waitMs(180);
    }
    return false;
  }

  async function addSingleContactToOpenGroup(item, targetGroupName, sendPrivateInvite) {
    const modalRes = await openAddMemberModal(targetGroupName);
    if (!modalRes.ok) {
      return { added: false, invited: false, fatal: true, reason: modalRes.reason };
    }

    const dialog = modalRes.dialog;
    const searchInput =
      dialog.querySelector(
        'input[type="text"], input[type="search"], input[type="tel"], input:not([type="checkbox"]):not([type="radio"]):not([type="hidden"])'
      ) ||
      dialog.querySelector('[contenteditable="true"][role="textbox"]') ||
      dialog.querySelector('[contenteditable="true"]');

    if (!searchInput) {
      await closeParticipantsDialog();
      return { added: false, invited: false, fatal: true, reason: 'Campo de busca não encontrado na janela de adição.' };
    }

    // Evita disparar múltiplas consultas ao servidor sem necessidade: busca +55 primeiro e só tenta fallback se explicitamente não achar
    const searchQueries = [item.phone];
    if (item.digits && item.digits !== item.phone) searchQueries.push(item.digits);

    let lookup = { state: 'none', row: null, checkbox: null, rawCheckbox: null };
    for (const q of Array.from(new Set(searchQueries))) {
      await typeHumanlyInSearchModal(searchInput, q);
      await humanPause(420, 720);
      for (let w = 0; w < 22; w += 1) {
        await waitMs(200);
        lookup = findSelectableRowInAddDialog(dialog, item.digits);
        if (lookup.state === 'selectable' || lookup.state === 'already_in_group') {
          break;
        }
        const stillLoading = Boolean(dialog.querySelector('[role="progressbar"], [data-icon*="spinner"]'));
        if (lookup.state === 'not_found' && !stillLoading && w >= 4) {
          break;
        }
      }
      if (lookup.state === 'selectable' || lookup.state === 'already_in_group') break;
    }

    if (lookup.state === 'already_in_group') {
      await closeParticipantsDialog();
      return { added: false, invited: false, fatal: false, reason: 'Já está no grupo' };
    }

    if (lookup.state !== 'selectable' || !lookup.row) {
      await closeParticipantsDialog();
      return { added: false, invited: false, fatal: false, reason: 'Número não encontrado no WhatsApp / fora da agenda' };
    }

    await humanPause(340, 680);

    const hadConfirmBefore = Boolean(findConfirmButtonInDialog(dialog));

    // Marca o quadrinho verde do contato com toque real sem risco de desmarcar
    const checkIsSelected = () =>
      isContactSelectedInAddDialog(dialog, lookup.row, lookup.checkbox, lookup.rawCheckbox, item.digits, hadConfirmBefore);

    if (!checkIsSelected()) {
      if (lookup.checkbox) {
        await simulateHumanTap(lookup.checkbox);
        await humanPause(320, 560);
      }
    }

    if (!checkIsSelected()) {
      await simulateHumanTap(lookup.row);
      await humanPause(320, 560);
    }

    if (!checkIsSelected()) {
      const rowRect = lookup.row.getBoundingClientRect();
      const cbPoint = { x: rowRect.left + 28, y: rowRect.top + rowRect.height / 2 };
      const hitEl = document.elementFromPoint(cbPoint.x, cbPoint.y);
      if (hitEl && dialog.contains(hitEl)) {
        await simulateHumanTap(hitEl, cbPoint);
        await humanPause(320, 560);
      }
    }

    if (!checkIsSelected()) {
      const rowRect = lookup.row.getBoundingClientRect();
      const midPoint = { x: rowRect.left + Math.min(180, rowRect.width * 0.5), y: rowRect.top + rowRect.height / 2 };
      const hitMid = document.elementFromPoint(midPoint.x, midPoint.y);
      if (hitMid && dialog.contains(hitMid)) {
        await simulateHumanTap(hitMid, midPoint);
        await humanPause(320, 560);
      }
    }

    const confirmBtn = findConfirmButtonInDialog(dialog);
    if (!confirmBtn) {
      await closeParticipantsDialog();
      return { added: false, invited: false, fatal: false, reason: 'Contato encontrado, mas o checkbox não ficou selecionado.' };
    }

    await humanPause(300, 620);
    await simulateHumanTap(confirmBtn);
    await humanPause(450, 780);

    // Passo 2 e 3: Aguarda "Deseja adicionar ...?" -> toca "Adicionar membro" -> aguarda resposta ("Não foi possível adicionar..." -> "Convidar para grupo" -> envio)
    let handledConfirmModal = false;
    let confirmClickedAt = Date.now();
    let emptyDialogTicks = 0;

    for (let tick = 0; tick < 42; tick += 1) {
      const candidate = getTopMostDialog();
      const isStillSearchModal =
        candidate &&
        candidate === dialog &&
        Boolean(candidate.querySelector('input[type="text"], input[type="search"], [contenteditable="true"]')) &&
        /mudar permissões|não está na sua lista/i.test(cleanInvisibleUnicode(candidate.innerText || ''));

      const activeDialog = candidate && !isStillSearchModal ? candidate : null;

      if (activeDialog) {
        emptyDialogTicks = 0;
        const txt = cleanInvisibleUnicode(activeDialog.innerText || '');

        if (/grupo.*cheio|limite.*participantes|máximo.*participantes|group is full|maximum.*participants/i.test(txt)) {
          await closeParticipantsDialog();
          return { added: false, invited: false, fatal: true, reason: 'Grupo cheio (limite de participantes atingido)' };
        }

        const isPrivacyModal =
          /não foi possível adicionar|convidar para(?:\s+o)?\s+grupo|conversa individual|enviar (?:o )?convite|couldn't add|invite to group|privacidade/i.test(
            txt
          ) || Boolean(findPrivateInviteTriggerInModal(activeDialog));

        if (isPrivacyModal) {
          if (sendPrivateInvite) {
            const sent = await trySendPrivateInviteInModal(activeDialog);
            await closeParticipantsDialog();
            if (sent) {
              return { added: false, invited: true, fatal: false, reason: 'Não foi possível adicionar — convite enviado no privado' };
            }
          }
          const cancelBtn = Array.from(activeDialog.querySelectorAll('button, [role="button"]')).find((b) =>
            /^(cancelar|fechar|cancel|close|agora não)$/i.test(cleanInvisibleUnicode(b.textContent || b.getAttribute('aria-label') || ''))
          );
          if (cancelBtn) await simulateHumanTap(cancelBtn);
          else await closeParticipantsDialog();
          await humanPause(220, 420);
          return { added: false, invited: false, fatal: false, reason: 'Restrição de privacidade (convite não enviado)' };
        }

        if (!handledConfirmModal) {
          const secondaryConfirm = Array.from(activeDialog.querySelectorAll('button, [role="button"]')).find((b) => {
            if (b.disabled || b.getAttribute('aria-disabled') === 'true') return false;
            const lbl = cleanInvisibleUnicode(b.textContent || b.getAttribute('aria-label') || '').trim();
            return /^(adicionar membro|adicionar|confirmar|ok|add member|add)$/i.test(lbl);
          });
          if (secondaryConfirm) {
            handledConfirmModal = true;
            confirmClickedAt = Date.now();
            await humanPause(280, 580);
            await simulateHumanTap(secondaryConfirm);
            await humanPause(480, 780);
            continue;
          }
        }
      } else {
        emptyDialogTicks += 1;
        // Só assume sucesso se já passou tempo suficiente após confirmar e nenhum modal de erro/convite abriu
        if (handledConfirmModal && emptyDialogTicks >= 8 && Date.now() - confirmClickedAt >= 1800) {
          break;
        }
        if (!handledConfirmModal && emptyDialogTicks >= 10) {
          break;
        }
      }

      const alertNow = document.querySelector('[role="alert"], [data-testid="toast"]');
      const alertNowText = cleanInvisibleUnicode(alertNow?.textContent || '');
      if (/grupo.*cheio|limite.*participantes|group is full|maximum/i.test(alertNowText)) {
        await closeParticipantsDialog();
        return { added: false, invited: false, fatal: true, reason: 'Grupo cheio (limite de participantes atingido)' };
      }

      await waitMs(180);
    }

    const alertEl = document.querySelector('[role="alert"], [data-testid="toast"]');
    const alertText = cleanInvisibleUnicode(alertEl?.textContent || '');
    if (/grupo.*cheio|limite.*participantes|group is full|maximum/i.test(alertText)) {
      await closeParticipantsDialog();
      return { added: false, invited: false, fatal: true, reason: 'Grupo cheio (limite de participantes atingido)' };
    }
    if (/tente novamente|muitas tentativas|aguarde|temporariamente|rate limit|too many|try again later|blocked|spam/i.test(alertText)) {
      await closeParticipantsDialog();
      return { added: false, invited: false, fatal: false, rateLimited: true, reason: alertText || 'WhatsApp pediu pausa temporária' };
    }
    if (/não foi possível|falha|erro|couldn't|failed|invalid/i.test(alertText)) {
      await closeParticipantsDialog();
      return { added: false, invited: false, fatal: false, reason: alertText || 'WhatsApp recusou a adição' };
    }

    await closeParticipantsDialog();
    return { added: true, invited: false, fatal: false, reason: 'Adicionado ao grupo' };
  }

  $('addTargetGroupSelect').addEventListener('change', (e) => {
    state.addTargetGroupId = e.target.value;
  });

  $('addTxtFileInput').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    $('addTxtManualInput').value = text;
    renderAddQueueSummary();
    showToast(`Arquivo "${file.name}" carregado: ${state.addQueueItems.length} contato(s).`);
    e.target.value = '';
  });

  $('addTxtManualInput').addEventListener('input', () => {
    renderAddQueueSummary();
  });

  $('addReportFilterSelect').addEventListener('change', (e) => {
    state.addReportFilter = e.target.value;
    renderAddReport();
  });

  $('btnStopGroupAdd').addEventListener('click', () => {
    state.addJobAborted = true;
    showToast('Interrompendo após o contato atual...');
  });

  const CHECKPOINT_STORAGE_KEY = 'wa_ge_add_checkpoint_v1';

  function loadGroupCheckpointMap() {
    try {
      const raw = window.localStorage.getItem(CHECKPOINT_STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : {};
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  }

  function saveGroupCheckpointSet(groupId, phoneSet) {
    if (!groupId) return;
    try {
      const all = loadGroupCheckpointMap();
      all[groupId] = Array.from(phoneSet).slice(-4000);
      window.localStorage.setItem(CHECKPOINT_STORAGE_KEY, JSON.stringify(all));
    } catch {
      // ignore storage quota errors
    }
  }

  function getGroupProcessedSet(groupId) {
    const all = loadGroupCheckpointMap();
    const list = Array.isArray(all[groupId]) ? all[groupId] : [];
    return new Set(list);
  }

  $('btnClearCheckpoint').addEventListener('click', () => {
    const groupId = $('addTargetGroupSelect').value;
    const all = loadGroupCheckpointMap();
    if (groupId && all[groupId]) {
      delete all[groupId];
      try {
        window.localStorage.setItem(CHECKPOINT_STORAGE_KEY, JSON.stringify(all));
      } catch {
        // ignore
      }
      showToast('Histórico deste grupo zerado.');
    } else {
      try {
        window.localStorage.removeItem(CHECKPOINT_STORAGE_KEY);
      } catch {
        // ignore
      }
      showToast('Histórico de retomada zerado.');
    }
  });

  $('stabilityRuleSelect').addEventListener('change', (e) => {
    const preset = e.target.value;
    if (preset === 'balanced') $('addDelaySelect').value = '11000';
    else if (preset === 'ultra_safe') $('addDelaySelect').value = '16000';
  });

  function hasDisconnectBannerInWhatsApp() {
    const conn = getConnectionStatus();
    if (!conn.connected) return conn.state === 'awaiting_login' ? 'qr' : 'disconnected';
    const sideText = cleanInvisibleUnicode(document.getElementById('side')?.innerText || '');
    if (/tentando conectar|telefone desconectado|reconectando|trying to reach phone|computer not connected/i.test(sideText)) {
      return 'reconnecting';
    }
    return '';
  }

  function getStabilityProfile() {
    const preset = $('stabilityRuleSelect')?.value || 'balanced';
    const manualDelay = Number.parseInt($('addDelaySelect')?.value || '11000', 10) || 11000;
    if (preset === 'ultra_safe') {
      return {
        name: 'Ultra Estável',
        baseDelayMs: 16000,
        jitterRatio: 0.75,
        shortBatchSize: 5,
        shortCooldownMs: 70000,
        longBatchSize: 15,
        longCooldownMs: 240000,
        maxPerCycle: 25
      };
    }
    if (preset === 'balanced') {
      return {
        name: 'Estável Padrão',
        baseDelayMs: 11000,
        jitterRatio: 0.64,
        shortBatchSize: 6,
        shortCooldownMs: 50000,
        longBatchSize: 20,
        longCooldownMs: 180000,
        maxPerCycle: 35
      };
    }
    return {
      name: 'Personalizado',
      baseDelayMs: manualDelay,
      jitterRatio: 0.65,
      shortBatchSize: 8,
      shortCooldownMs: 42000,
      longBatchSize: 22,
      longCooldownMs: 150000,
      maxPerCycle: 0
    };
  }

  async function waitWithCountdown(totalMs, labelPrefix) {
    const endAt = Date.now() + totalMs;
    let lastKeepalive = Date.now();
    while (Date.now() < endAt) {
      if (state.addJobAborted) return false;
      const remSec = Math.max(1, Math.ceil((endAt - Date.now()) / 1000));
      const modeTag = state.cdpActive ? 'Toque Real' : 'Toque DOM';
      $('addProgressLabel').textContent = `[${modeTag}] ${labelPrefix} (${remSec}s)...`;
      if (state.cdpActive && Date.now() - lastKeepalive >= 14000) {
        lastKeepalive = Date.now();
        const ka = await sendBgMessage({ type: 'CDP_KEEPALIVE' });
        if (ka && ka.ok && !ka.attached) {
          state.cdpActive = false;
        }
      }
      // Se WhatsApp desconectar durante a pausa, aguarda estabilizar antes de contar como pronto
      const disc = hasDisconnectBannerInWhatsApp();
      if (disc === 'qr') return false;
      await waitMs(Math.min(500, Math.max(80, endAt - Date.now())));
    }
    return !state.addJobAborted;
  }

  $('btnStartGroupAdd').addEventListener('click', async () => {
    if (state.addJobRunning) return;
    const groupId = $('addTargetGroupSelect').value;
    const targetGroup = state.groups.find((g) => g.id === groupId);
    if (!targetGroup) {
      showToast('Selecione um grupo de destino primeiro.');
      return;
    }

    renderAddQueueSummary();
    if (state.addQueueItems.length === 0) {
      showToast('Carregue um arquivo .txt ou informe ao menos um número.');
      return;
    }

    const profile = getStabilityProfile();
    const sendPrivateInvite = Boolean($('chkSendPrivateInvite')?.checked);
    const autoCooldown = Boolean($('chkAutoCooldown')?.checked);
    const resumeCheckpoint = Boolean($('chkResumeCheckpoint')?.checked);
    const useRealTouch = Boolean($('chkRealTouchMode')?.checked);
    const processedSet = resumeCheckpoint ? getGroupProcessedSet(targetGroup.id) : new Set();

    state.addJobRunning = true;
    state.addJobAborted = false;
    state.addReportItems = [];
    renderAddReport();

    $('btnStartGroupAdd').disabled = true;
    $('btnStopGroupAdd').disabled = false;
    $('addProgressBox').style.display = 'flex';
    $('addProgressFill').style.width = '0%';
    $('addProgressLabel').textContent = `Ativando toque humano e abrindo "${targetGroup.name}"...`;

    try {
      if (useRealTouch) {
        await attachCdpSession();
      }
      const modeTag = state.cdpActive ? 'Toque Real (isTrusted)' : 'Toque Humano DOM';

      await closeParticipantsDialog();
      const focused = await focusGroupInWhatsAppAsync(targetGroup.name);
      if (!focused.ok) {
        showToast(focused.error || `Não foi possível abrir "${targetGroup.name}" no WhatsApp Web.`);
        return;
      }

      let processedInAttempt = 0;
      let rateLimitHits = 0;
      let consecutiveErrorHits = 0;
      let consecutiveInvites = 0;

      for (let i = 0; i < state.addQueueItems.length; i += 1) {
        if (state.addJobAborted) break;

        const item = state.addQueueItems[i];
        const pct = Math.round(((i + 1) / state.addQueueItems.length) * 100);
        $('addProgressFill').style.width = `${pct}%`;

        if (resumeCheckpoint && processedSet.has(item.phone)) {
          state.addReportItems.push({
            phone: item.phone,
            name: item.name,
            groupName: targetGroup.name,
            added: false,
            invited: false,
            reason: 'Pulado (já processado anteriormente)'
          });
          renderAddReport();
          continue;
        }

        if (autoCooldown && profile.maxPerCycle > 0 && processedInAttempt >= profile.maxPerCycle) {
          const cycleMsg = `Teto seguro de ${profile.maxPerCycle} contatos atingido neste ciclo (progresso salvo). Aguarde alguns minutos e clique em Iniciar novamente para retomar daqui.`;
          for (let j = i; j < state.addQueueItems.length; j += 1) {
            const rest = state.addQueueItems[j];
            state.addReportItems.push({
              phone: rest.phone,
              name: rest.name,
              groupName: targetGroup.name,
              added: false,
              invited: false,
              reason: cycleMsg
            });
          }
          renderAddReport();
          showToast(`Ciclo seguro concluído (${profile.maxPerCycle} contatos). Progresso salvo para retomada!`);
          break;
        }

        // Verifica se a sessão do WhatsApp desconectou antes de prosseguir
        let disc = hasDisconnectBannerInWhatsApp();
        if (disc) {
          for (let w = 0; w < 35 && disc && disc !== 'qr' && !state.addJobAborted; w += 1) {
            $('addProgressLabel').textContent = `WhatsApp reconectando... aguardando estabilizar (${35 - w}s)`;
            await waitMs(1500);
            disc = hasDisconnectBannerInWhatsApp();
          }
          if (disc) {
            const msg =
              disc === 'qr'
                ? 'Sessão do WhatsApp desconectou (QR Code). Reconecte e retome do ponto salvo.'
                : 'Conexão instável no WhatsApp. Pausado automaticamente para proteger a conta.';
            for (let j = i; j < state.addQueueItems.length; j += 1) {
              const rest = state.addQueueItems[j];
              state.addReportItems.push({
                phone: rest.phone,
                name: rest.name,
                groupName: targetGroup.name,
                added: false,
                invited: false,
                reason: msg
              });
            }
            renderAddReport();
            showToast(msg);
            break;
          }
        }

        $('addProgressLabel').textContent = `[${modeTag}] ${i + 1}/${state.addQueueItems.length} (${profile.name}): ${item.phone}`;

        if (!item.validForSearch) {
          processedSet.add(item.phone);
          saveGroupCheckpointSet(targetGroup.id, processedSet);
          state.addReportItems.push({
            phone: item.phone,
            name: item.name,
            groupName: targetGroup.name,
            added: false,
            invited: false,
            reason: item.invalidReason || 'Número inválido'
          });
          renderAddReport();
          continue;
        }

        const res = await addSingleContactToOpenGroup(item, targetGroup.name, sendPrivateInvite);

        if (res.rateLimited) {
          rateLimitHits += 1;
          if (rateLimitHits >= 2) {
            const rlMsg = 'WhatsApp limitou temporariamente. Pausado com segurança — aguarde 15–30 min e retome.';
            state.addReportItems.push({
              phone: item.phone,
              name: item.name,
              groupName: targetGroup.name,
              added: false,
              invited: false,
              reason: rlMsg
            });
            for (let j = i + 1; j < state.addQueueItems.length; j += 1) {
              const rest = state.addQueueItems[j];
              state.addReportItems.push({
                phone: rest.phone,
                name: rest.name,
                groupName: targetGroup.name,
                added: false,
                invited: false,
                reason: rlMsg
              });
            }
            renderAddReport();
            showToast(rlMsg);
            break;
          }
          await waitWithCountdown(120000, 'Limite detectado — esfriando sessão por segurança');
          i -= 1; // tenta novamente o mesmo contato após esfriar
          continue;
        }

        rateLimitHits = 0;
        processedInAttempt += 1;

        if (res.invited) consecutiveInvites += 1;
        else consecutiveInvites = 0;

        const isDefinitiveOutcome =
          res.added ||
          res.invited ||
          /já está no grupo|não encontrado|privacidade|grupo cheio/i.test(res.reason || '');

        if (isDefinitiveOutcome) {
          processedSet.add(item.phone);
          saveGroupCheckpointSet(targetGroup.id, processedSet);
          consecutiveErrorHits = 0;
        } else {
          consecutiveErrorHits += 1;
        }

        state.addReportItems.push({
          phone: item.phone,
          name: item.name,
          groupName: targetGroup.name,
          added: Boolean(res.added),
          invited: Boolean(res.invited),
          reason: res.reason || (res.added ? 'Adicionado ao grupo' : 'Não adicionado')
        });
        renderAddReport();

        if (res.fatal) {
          for (let j = i + 1; j < state.addQueueItems.length; j += 1) {
            const rest = state.addQueueItems[j];
            state.addReportItems.push({
              phone: rest.phone,
              name: rest.name,
              groupName: targetGroup.name,
              added: false,
              invited: false,
              reason: res.reason
            });
          }
          renderAddReport();
          showToast(res.reason);
          break;
        }

        if (consecutiveErrorHits >= 5) {
          await waitWithCountdown(45000, '5 falhas seguidas detectadas — aguardando interface estabilizar');
          consecutiveErrorHits = 0;
        }

        if (i < state.addQueueItems.length - 1 && !state.addJobAborted) {
          if (autoCooldown && consecutiveInvites >= 5) {
            consecutiveInvites = 0;
            await waitWithCountdown(randInt(42000, 58000), 'Pausa extra após sequência de convites no privado');
          } else if (autoCooldown && processedInAttempt > 0 && processedInAttempt % profile.longBatchSize === 0) {
            const longMs = profile.longCooldownMs + randInt(5000, 28000);
            await waitWithCountdown(longMs, `Descanso longo antiqueda após ${processedInAttempt} contatos`);
          } else if (autoCooldown && processedInAttempt > 0 && processedInAttempt % profile.shortBatchSize === 0) {
            const shortMs = profile.shortCooldownMs + randInt(4000, 16000);
            await waitWithCountdown(shortMs, `Pausa antiqueda após ${processedInAttempt} contatos`);
          } else {
            const inviteExtraMs = res.invited ? randInt(10000, 18000) : 0;
            const jitterMs =
              profile.baseDelayMs +
              Math.floor(Math.random() * Math.max(1500, Math.round(profile.baseDelayMs * profile.jitterRatio))) +
              inviteExtraMs;
            const label = res.invited
              ? `Pausa reforçada pós-convite privado (${i + 1}/${state.addQueueItems.length})`
              : `Intervalo humano seguro (${i + 1}/${state.addQueueItems.length})`;
            await waitWithCountdown(jitterMs, label);
          }
        }
      }

      const addedTotal = state.addReportItems.filter((r) => r.added).length;
      const invitedTotal = state.addReportItems.filter((r) => !r.added && r.invited).length;
      const failedTotal = state.addReportItems.length - addedTotal - invitedTotal;
      $('addProgressLabel').textContent = state.addJobAborted
        ? `Interrompido: ${addedTotal} adicionado(s), ${invitedTotal} convite(s), ${failedTotal} não adicionado(s).`
        : `Concluído: ${addedTotal} adicionado(s), ${invitedTotal} convite(s), ${failedTotal} não adicionado(s).`;
      showToast(`Relatório: ${addedTotal} adicionado(s), ${invitedTotal} convite(s), ${failedTotal} não adicionado(s).`);
    } finally {
      await detachCdpSession();
      state.addJobRunning = false;
      $('btnStartGroupAdd').disabled = false;
      $('btnStopGroupAdd').disabled = true;
    }
  });

  $('btnCopyAddedReport').addEventListener('click', async () => {
    const added = state.addReportItems.filter((r) => r.added);
    if (added.length === 0) return showToast('Nenhum contato adicionado no relatório.');
    try {
      await navigator.clipboard.writeText(added.map((r) => r.phone).join('\n'));
      showToast(`${added.length} adicionado(s) copiado(s).`);
    } catch {
      showToast('Erro ao copiar para área de transferência.');
    }
  });

  $('btnCopyFailedReport').addEventListener('click', async () => {
    const failed = state.addReportItems.filter((r) => !r.added);
    if (failed.length === 0) return showToast('Nenhum contato não adicionado no relatório.');
    try {
      await navigator.clipboard.writeText(failed.map((r) => `${r.phone} - ${r.reason}`).join('\n'));
      showToast(`${failed.length} registro(s) copiado(s).`);
    } catch {
      showToast('Erro ao copiar para área de transferência.');
    }
  });

  $('btnExportAddReportCsv').addEventListener('click', () => {
    if (state.addReportItems.length === 0) return showToast('Nenhum relatório gerado ainda.');
    const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const rows = [['Telefone', 'Nome', 'Grupo', 'Resultado', 'Motivo'].map(esc).join(';')];
    state.addReportItems.forEach((r) => {
      const statusTxt = r.added ? 'Adicionado' : r.invited ? 'Convite privado' : 'Não adicionado';
      rows.push([r.phone, r.name || 'Não informado', r.groupName, statusTxt, r.reason].map(esc).join(';'));
    });
    const stamp = new Date().toISOString().slice(0, 10);
    triggerDownload(new Blob(['\uFEFF' + rows.join('\r\n')], { type: 'text/csv;charset=utf-8;' }), `wa_relatorio_adicao_${stamp}.csv`);
    showToast(`Relatório CSV baixado (${state.addReportItems.length} registros).`);
  });

  // Listener de mensagens do Popup (barra do Chrome)
  try {
    chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
      if (!message || !message.action) return false;
      if (message.action === 'GET_STATUS') {
        sendResponse({ ok: true, status: getConnectionStatus(), sidebarOpen: state.sidebarOpen });
        return false;
      }
      if (message.action === 'TOGGLE_SIDEBAR') {
        setDrawerOpen(typeof message.payload?.open === 'boolean' ? message.payload.open : !state.sidebarOpen);
        sendResponse({ ok: true, sidebarOpen: state.sidebarOpen });
        return false;
      }
      if (message.action === 'SCAN_GROUPS') {
        const res = runScan(true);
        sendResponse(res);
        return false;
      }
      return false;
    });
  } catch {
    // Ignora se runtime indisponível
  }

  // Observa carregamento de #pane-side e abertura de grupos automaticamente
  let domTimer = null;
  const observer = new MutationObserver(() => {
    if (domTimer) clearTimeout(domTimer);
    domTimer = setTimeout(() => {
      renderConnection();
      if (state.sidebarOpen && !state.addJobRunning) {
        runScan(true);
        captureActiveGroup(true);
      }
    }, 800);
  });
  observer.observe(document.body, { childList: true, subtree: true });

  // Inicializa estado salvo
  loadFromStorage(() => {
    renderConnection();
    renderGroups();
    renderResults();
    renderAddReport();
  });
})();
