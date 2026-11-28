/**
 * WA GROUP EXTRACTOR — Controlador do Popup da Barra do Chrome
 */

import { sendToWhatsAppTab } from './modules/domBridge.js';
import { getStorage, setStorage } from './utils/storage.js';
import { exportContactsToTxt } from './export/txtExporter.js';
import { exportContactsToXlsx } from './export/xlsxExporter.js';
import { exportContactsToCsv } from './export/csvExporter.js';

const dom = {
  connDot: document.getElementById('popupConnDot'),
  connText: document.getElementById('popupConnText'),
  btnOpenWhatsAppPanel: document.getElementById('btnOpenWhatsAppPanel'),
  btnPopupSync: document.getElementById('btnPopupSync'),
  popupGroupsCount: document.getElementById('popupGroupsCount'),
  popupUniqueCount: document.getElementById('popupUniqueCount'),
  btnQuickTxt: document.getElementById('btnQuickTxt'),
  btnQuickXlsx: document.getElementById('btnQuickXlsx'),
  btnQuickCsv: document.getElementById('btnQuickCsv'),
  popupFeedback: document.getElementById('popupFeedback')
};

let cachedState = {
  groupsCache: [],
  processedContacts: null
};

function setFeedback(msg) {
  dom.popupFeedback.textContent = msg;
}

async function ensureContentScriptOnWhatsAppTab() {
  if (typeof chrome === 'undefined' || !chrome.tabs || !chrome.scripting) return;
  const tabs = await chrome.tabs.query({ url: 'https://web.whatsapp.com/*' });
  if (!tabs || tabs.length === 0) return;
  const target = tabs.find((t) => t.active) || tabs[0];

  try {
    await chrome.tabs.sendMessage(target.id, { action: 'GET_STATUS' });
  } catch {
    // Injeta content.js caso a aba do WhatsApp Web já estivesse aberta antes da instalação
    try {
      await chrome.scripting.executeScript({
        target: { tabId: target.id },
        files: ['content.js']
      });
    } catch {
      // Ignora caso a aba ainda esteja carregando
    }
  }
}

async function refreshPopupStatus() {
  await ensureContentScriptOnWhatsAppTab();

  const saved = await getStorage(['groupsCache', 'processedContacts']);
  cachedState.groupsCache = Array.isArray(saved.groupsCache) ? saved.groupsCache : [];
  cachedState.processedContacts = saved.processedContacts || null;

  dom.popupGroupsCount.textContent = String(cachedState.groupsCache.length);
  const uniqueCount = cachedState.processedContacts?.uniqueRecords?.length || 0;
  dom.popupUniqueCount.textContent = String(uniqueCount);

  const res = await sendToWhatsAppTab('GET_STATUS');
  dom.connDot.classList.remove('is-online', 'is-warning');
  if (res && res.ok && res.status?.connected) {
    dom.connDot.classList.add('is-online');
    dom.connText.textContent = res.status.label;
  } else if (res && res.status?.state === 'awaiting_login') {
    dom.connDot.classList.add('is-warning');
    dom.connText.textContent = 'Aguardando QR Code no WhatsApp Web';
  } else {
    dom.connText.textContent = res?.error || 'Abra web.whatsapp.com';
  }
}

dom.btnOpenWhatsAppPanel.addEventListener('click', async () => {
  await ensureContentScriptOnWhatsAppTab();
  chrome.runtime.sendMessage({ type: 'FOCUS_WHATSAPP_TAB' }, async (focusRes) => {
    if (focusRes && !focusRes.created) {
      await sendToWhatsAppTab('TOGGLE_SIDEBAR', { open: true });
    }
    window.close();
  });
});

dom.btnPopupSync.addEventListener('click', async () => {
  await ensureContentScriptOnWhatsAppTab();
  const scanRes = await sendToWhatsAppTab('SCAN_GROUPS');
  if (scanRes && scanRes.ok) {
    const incoming = scanRes.groups || [];
    const mergedMap = new Map(cachedState.groupsCache.map((g) => [g.id, g]));
    incoming.forEach((g) => {
      const prev = mergedMap.get(g.id);
      mergedMap.set(g.id, {
        ...g,
        selected: prev ? prev.selected : false,
        participants: prev?.participants?.length ? prev.participants : g.participants
      });
    });
    cachedState.groupsCache = Array.from(mergedMap.values());
    await setStorage({ groupsCache: cachedState.groupsCache });
    dom.popupGroupsCount.textContent = String(cachedState.groupsCache.length);
    setFeedback(`${cachedState.groupsCache.length} grupo(s) sincronizado(s).`);
  } else {
    setFeedback(scanRes?.error || 'Abra e conecte o WhatsApp Web para sincronizar.');
  }
});

function getSelectedRecords() {
  const list = cachedState.processedContacts?.uniqueRecords || [];
  return list.filter((r) => r.selected);
}

dom.btnQuickTxt.addEventListener('click', () => {
  const selected = getSelectedRecords();
  if (selected.length === 0) {
    setFeedback('Nenhum contato processado/selecionado para exportar.');
    return;
  }
  const res = exportContactsToTxt(
    cachedState.processedContacts.uniqueRecords,
    cachedState.processedContacts.allProcessedRecords || [],
    { mode: 'unique', onlyValid: true }
  );
  setFeedback(`TXT gerado: ${res.count} número(s).`);
});

dom.btnQuickXlsx.addEventListener('click', () => {
  const selected = getSelectedRecords();
  if (selected.length === 0) {
    setFeedback('Nenhum contato processado/selecionado para exportar.');
    return;
  }
  const res = exportContactsToXlsx(selected, { detailLevel: 'simple' });
  setFeedback(`XLSX gerado: ${res.count} registro(s).`);
});

dom.btnQuickCsv.addEventListener('click', () => {
  const selected = getSelectedRecords();
  if (selected.length === 0) {
    setFeedback('Nenhum contato processado/selecionado para exportar.');
    return;
  }
  const res = exportContactsToCsv(selected, { detailLevel: 'detailed' });
  setFeedback(`CSV gerado: ${res.count} registro(s).`);
});

refreshPopupStatus();
