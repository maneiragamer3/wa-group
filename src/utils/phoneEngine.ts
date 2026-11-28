export type ContactStatus = 'valid' | 'review' | 'invalid';

export interface RawGroupParticipant {
  name: string;
  phone: string;
  sourceType?: string;
}

export interface WhatsAppGroupItem {
  id: string;
  name: string;
  participantCount: number;
  selected: boolean;
  participants: RawGroupParticipant[];
}

export interface NormalizedPhoneResult {
  raw: string;
  normalized: string;
  status: ContactStatus;
  statusLabel: string;
  reason: string;
  isBrazilian: boolean;
  isInternational: boolean;
}

export interface UniqueContactRecord {
  id: string;
  dedupKey: string;
  phone: string;
  displayName: string;
  originGroups: string[];
  occurrences: number;
  duplicateCount: number;
  isDuplicate: boolean;
  status: ContactStatus;
  statusLabel: string;
  reason: string;
  hasPhone: boolean;
  selected: boolean;
}

export interface ProcessedContactEntry {
  id: string;
  dedupKey: string;
  rawPhone: string;
  phone: string;
  displayName: string;
  groupId: string;
  groupName: string;
  status: ContactStatus;
  statusLabel: string;
  reason: string;
  hasPhone: boolean;
}

export interface ProcessingStats {
  totalProcessed: number;
  totalValid: number;
  totalUnique: number;
  totalDuplicates: number;
  totalInvalid: number;
  totalReview: number;
}

export interface ParsedTxtContact {
  id: string;
  rawPhone: string;
  phone: string;
  digits: string;
  name: string;
  validForSearch: boolean;
  invalidReason: string;
}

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

function sanitizeRawPhone(rawInput: string) {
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

function isRepeatedSequence(digits: string): boolean {
  return /^(\d)\1+$/.test(digits);
}

export function normalizePhoneNumber(rawInput: string): NormalizedPhoneResult {
  const raw = String(rawInput ?? '').trim();
  if (!raw) {
    return {
      raw,
      normalized: '',
      status: 'invalid',
      statusLabel: 'Inválido',
      reason: 'Número vazio',
      isBrazilian: false,
      isInternational: false
    };
  }

  const { digits, hasPlus } = sanitizeRawPhone(raw);

  if (!digits || digits.length < 8) {
    return {
      raw,
      normalized: raw,
      status: 'invalid',
      statusLabel: 'Inválido',
      reason: 'Número incompleto (menos de 8 dígitos)',
      isBrazilian: false,
      isInternational: false
    };
  }
  if (digits.length > 15) {
    return {
      raw,
      normalized: raw,
      status: 'invalid',
      statusLabel: 'Inválido',
      reason: 'Excede o limite E.164 (15 dígitos)',
      isBrazilian: false,
      isInternational: false
    };
  }
  if (isRepeatedSequence(digits)) {
    return {
      raw,
      normalized: raw,
      status: 'invalid',
      statusLabel: 'Inválido',
      reason: 'Sequência repetida inválida',
      isBrazilian: false,
      isInternational: false
    };
  }

  if ((hasPlus && digits.startsWith('55')) || (!hasPlus && digits.startsWith('55') && (digits.length === 12 || digits.length === 13))) {
    const national = digits.slice(2);
    if (national.length < 10 || national.length > 11) {
      return {
        raw,
        normalized: `+${digits}`,
        status: 'invalid',
        statusLabel: 'Inválido',
        reason: 'Número +55 com dígitos incompatíveis',
        isBrazilian: true,
        isInternational: false
      };
    }
    const ddd = national.slice(0, 2);
    const subscriber = national.slice(2);
    if (!VALID_BR_DDDS.has(ddd)) {
      return {
        raw,
        normalized: `+55${national}`,
        status: 'invalid',
        statusLabel: 'Inválido',
        reason: `DDD brasileiro inválido (${ddd})`,
        isBrazilian: true,
        isInternational: false
      };
    }
    if (isRepeatedSequence(subscriber)) {
      return {
        raw,
        normalized: `+55${national}`,
        status: 'invalid',
        statusLabel: 'Inválido',
        reason: 'Dígitos repetidos inválidos',
        isBrazilian: true,
        isInternational: false
      };
    }
    if (national.length === 11) {
      if (subscriber.startsWith('9') && /^[6-9]/.test(subscriber[1])) {
        return {
          raw,
          normalized: `+55${national}`,
          status: 'valid',
          statusLabel: 'Válido',
          reason: 'Celular brasileiro padronizado (+55DDNUMERO)',
          isBrazilian: true,
          isInternational: false
        };
      }
      return {
        raw,
        normalized: `+55${national}`,
        status: 'review',
        statusLabel: 'Revisão',
        reason: 'Formato móvel fora do padrão 9[6-9]XXXXXXX',
        isBrazilian: true,
        isInternational: false
      };
    }
    if (/^[2-5]/.test(subscriber)) {
      return {
        raw,
        normalized: `+55${national}`,
        status: 'valid',
        statusLabel: 'Válido',
        reason: 'Telefone fixo brasileiro padronizado',
        isBrazilian: true,
        isInternational: false
      };
    }
    return {
      raw,
      normalized: `+55${national}`,
      status: 'review',
      statusLabel: 'Revisão',
      reason: 'Número BR de 10 dígitos sem 9º dígito',
      isBrazilian: true,
      isInternational: false
    };
  }

  if (hasPlus && !digits.startsWith('55')) {
    return {
      raw,
      normalized: `+${digits}`,
      status: 'valid',
      statusLabel: 'Válido (Int.)',
      reason: 'Número internacional E.164 preservado',
      isBrazilian: false,
      isInternational: true
    };
  }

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
        return {
          raw,
          normalized: `+55${localDigits}`,
          status: 'valid',
          statusLabel: 'Válido',
          reason: 'DDI +55 aplicado sobre DDD válido',
          isBrazilian: true,
          isInternational: false
        };
      }
      return {
        raw,
        normalized: `+55${localDigits}`,
        status: 'review',
        statusLabel: 'Revisão',
        reason: 'DDD válido, verificar padrão do assinante',
        isBrazilian: true,
        isInternational: false
      };
    }
  }

  if (localDigits.length === 10) {
    const ddd = localDigits.slice(0, 2);
    const subscriber = localDigits.slice(2);
    if (VALID_BR_DDDS.has(ddd)) {
      if (/^[2-5]/.test(subscriber)) {
        return {
          raw,
          normalized: `+55${localDigits}`,
          status: 'valid',
          statusLabel: 'Válido',
          reason: 'Telefone fixo nacional padronizado',
          isBrazilian: true,
          isInternational: false
        };
      }
      return {
        raw,
        normalized: `+55${localDigits}`,
        status: 'review',
        statusLabel: 'Revisão',
        reason: '10 dígitos com DDD válido sem 9º dígito',
        isBrazilian: true,
        isInternational: false
      };
    }
  }

  if (localDigits.length === 8 || localDigits.length === 9) {
    return {
      raw,
      normalized: raw,
      status: 'invalid',
      statusLabel: 'Inválido',
      reason: 'Número sem DDD — não inferido automaticamente',
      isBrazilian: false,
      isInternational: false
    };
  }

  return {
    raw,
    normalized: hasPlus ? `+${digits}` : raw,
    status: 'review',
    statusLabel: 'Revisão',
    reason: 'Formato requer conferência manual',
    isBrazilian: false,
    isInternational: false
  };
}

export function processAndDeduplicate(
  rawRecords: Array<{ id?: string; phone: string; name: string; groupId: string; groupName: string }>
): {
  uniqueRecords: UniqueContactRecord[];
  allProcessedRecords: ProcessedContactEntry[];
  stats: ProcessingStats;
} {
  const allProcessedRecords: ProcessedContactEntry[] = [];
  const byKey = new Map<string, UniqueContactRecord>();
  let totalValid = 0;
  let totalInvalid = 0;
  let totalReview = 0;

  rawRecords.forEach((item, index) => {
    const rawPhone = String(item.phone ?? '').trim();
    const displayName = String(item.name ?? '').trim();
    const groupName = String(item.groupName ?? 'Grupo sem nome').trim();
    const groupId = String(item.groupId ?? groupName).trim();

    if (!rawPhone) {
      if (!displayName) return;
      const hiddenKey = `HIDDEN::${displayName.toLowerCase()}`;
      totalReview += 1;

      const hiddenEntry: ProcessedContactEntry = {
        id: item.id || `rec_${index}_${hiddenKey}`,
        dedupKey: hiddenKey,
        rawPhone: '',
        phone: 'Oculto (Contato salvo)',
        displayName,
        groupId,
        groupName,
        status: 'review',
        statusLabel: 'Oculto / Salvo',
        reason: 'Contato salvo na agenda sem número visível na tela (cruzar com ContactsContract)',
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
        const existing = byKey.get(hiddenKey)!;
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

    const entry: ProcessedContactEntry = {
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
      const existing = byKey.get(dedupKey)!;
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

export function parseTxtContactsForGroupAdd(rawText: string): ParsedTxtContact[] {
  const lines = String(rawText || '')
    .split(/\r?\n/)
    .map((l) => l.replace(/[\u200e\u200f\u202a-\u202e\u00a0\u202f]/g, ' ').trim())
    .filter(Boolean);

  const seen = new Set<string>();
  const items: ParsedTxtContact[] = [];

  lines.forEach((line, idx) => {
    const matches = line.match(/(?:\+|00)?\s*\d[\d\s().-]{7,24}\d/g) || [];
    let rawPhone = matches[0]?.trim() || '';
    if (!rawPhone) {
      const fallback = line.match(/\d{8,15}/);
      if (fallback) rawPhone = fallback[0];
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

    const digits = (norm.normalized || rawPhone).replace(/\D/g, '');
    items.push({
      id: `add_${idx}_${key}`,
      rawPhone,
      phone: norm.normalized || rawPhone,
      digits,
      name,
      validForSearch: norm.status !== 'invalid',
      invalidReason: norm.status === 'invalid' ? norm.reason : ''
    });
  });

  return items;
}

function triggerDownload(blob: Blob, filename: string) {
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

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) {
    crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export function buildZipBlob(files: Array<{ name: string; content: string }>): Blob {
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  files.forEach((entry) => {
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
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);

  return new Blob(
    [...localParts, ...centralParts, eocd].map((part) => new Uint8Array(part)),
    { type: 'application/zip' }
  );
}

export function exportTxtContacts(records: UniqueContactRecord[]): { count: number; filename: string } {
  const valid = records.filter((r) => r.selected && r.hasPhone && r.status === 'valid');
  const lines = Array.from(new Set(valid.map((r) => r.phone)));
  const stamp = new Date().toISOString().slice(0, 10);
  const filename = `wa_android_contatos_${stamp}.txt`;
  triggerDownload(new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' }), filename);
  return { count: lines.length, filename };
}

export function exportCsvContacts(records: UniqueContactRecord[], detailed: boolean): { count: number; filename: string } {
  const selected = records.filter((r) => r.selected && r.hasPhone);
  const esc = (v: string) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const rows: string[] = [];

  if (!detailed) {
    rows.push(esc('Telefone'));
    selected.forEach((r) => rows.push(esc(r.phone)));
  } else {
    rows.push(['Telefone', 'Nome Exibido', 'Grupo de Origem', 'Status', 'Ocorrências'].map(esc).join(';'));
    selected.forEach((r) => {
      rows.push([r.phone, r.displayName, r.originGroups.join(' | '), r.statusLabel, String(r.occurrences)].map(esc).join(';'));
    });
  }

  const stamp = new Date().toISOString().slice(0, 10);
  const filename = `wa_android_${detailed ? 'detalhado' : 'simples'}_${stamp}.csv`;
  triggerDownload(new Blob(['\uFEFF' + rows.join('\r\n')], { type: 'text/csv;charset=utf-8;' }), filename);
  return { count: selected.length, filename };
}

export function exportXlsxContacts(records: UniqueContactRecord[], detailed: boolean): { count: number; filename: string } {
  const selected = records.filter((r) => r.selected && r.hasPhone);
  const escXml = (v: string) =>
    String(v ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&apos;');
  const colLetter = (i: number) => {
    let n = i + 1;
    let res = '';
    while (n > 0) {
      const rem = (n - 1) % 26;
      res = String.fromCharCode(65 + rem) + res;
      n = Math.floor((n - 1) / 26);
    }
    return res;
  };

  const rows: string[][] = [];
  if (!detailed) {
    rows.push(['Telefone']);
    selected.forEach((r) => rows.push([r.phone]));
  } else {
    rows.push(['Telefone', 'Nome Exibido', 'Grupo de Origem', 'Status', 'Ocorrências']);
    selected.forEach((r) => rows.push([r.phone, r.displayName, r.originGroups.join(' | '), r.statusLabel, String(r.occurrences)]));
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

  const styles =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF0F172A"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="49" fontId="1" fillId="2" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1"/><xf numFmtId="49" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs></styleSheet>';

  const zipBlob = buildZipBlob([
    {
      name: '[Content_Types].xml',
      content:
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>'
    },
    {
      name: '_rels/.rels',
      content:
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'
    },
    {
      name: 'xl/workbook.xml',
      content:
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Contatos" sheetId="1" r:id="rId1"/></sheets></workbook>'
    },
    {
      name: 'xl/_rels/workbook.xml.rels',
      content:
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>'
    },
    { name: 'xl/styles.xml', content: styles },
    { name: 'xl/worksheets/sheet1.xml', content: sheetLines.join('') }
  ]);

  const xlsxBlob = new Blob([zipBlob], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  });
  const stamp = new Date().toISOString().slice(0, 10);
  const filename = `wa_android_${detailed ? 'detalhado' : 'simples'}_${stamp}.xlsx`;
  triggerDownload(xlsxBlob, filename);
  return { count: selected.length, filename };
}

export function downloadProjectZip(files: Array<{ name: string; content: string }>, zipName: string) {
  const blob = buildZipBlob(files);
  triggerDownload(blob, zipName);
}
