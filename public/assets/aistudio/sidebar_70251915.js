/**
 * WA GROUP EXTRACTOR — Controlador do Painel Lateral (Sidebar)
 *
 * Conecta a interface ao content.js (via domBridge), gerencia estado local
 * de grupos e contatos, executa normalização (+55DDNUMERO), deduplicação
 * e gera downloads locais TXT, XLSX e CSV.
 */

import { sendToWhatsAppTab, subscribeToDomEvents } from './modules/domBridge.js';
import { GroupManager } from './modules/groupManager.js';
import { ContactProcessor } from './modules/contactProcessor.js';
import { getStorage, setStorage } from './utils/storage.js';
import { exportContactsToTxt, exportByGroupTxt } from './export/txtExporter.js';
import { exportContactsToCsv } from './export/csvExporter.js';
import { exportContactsToXlsx } from './export/xlsxExporter.js';

const groupManager = new GroupManager();
const contactProcessor = new ContactProcessor();

const dom = {
  connDot: document.getElementById('connDot'),
  connText: document.getElementById('connText'),
  btnRefreshHeader: document.getElementById('btnRefreshHeader'),
  btnCloseSidebar: document.getElementById('btnCloseSidebar'),
  navTabs: Array.from(document.querySelectorAll('.nav-tab')),
  tabPanels: Array.from(document.querySelectorAll('.tab-panel')),
  tabGroupsCount: document.getElementById('tabGroupsCount'),
  tabResultsCount: document.getElementById('tabResultsCount'),
  selectedGroupsBadge: document.getElementById('selectedGroupsBadge'),
  btnRefreshGroups: document.getElementById('btnRefreshGroups'),
  btnFilterWaGroups: document.getElementById('btnFilterWaGroups'),
  btnAutoScrollGroups: document.getElementById('btnAutoScrollGroups'),
  btnReadActiveGroup: document.getElementById('btnReadActiveGroup'),
  btnOpenGroupInfo: document.getElementById('btnOpenGroupInfo'),
  scanDiagnostic: document.getElementById('scanDiagnostic'),
  groupSearchInput: document.getElementById('groupSearchInput'),
  btnSelectAllGroups: document.getElementById('btnSelectAllGroups'),
  btnDeselectAllGroups: document.getElementById('btnDeselectAllGroups'),
  groupListContainer: document.getElementById('groupListContainer'),
  btnProcessSelected: document.getElementById('btnProcessSelected'),
  btnClearResults: document.getElementById('btnClearResults'),
  attachGroupSelect: document.getElementById('attachGroupSelect'),
  attachContactsInput: document.getElementById('attachContactsInput'),
  btnAttachContacts: document.getElementById('btnAttachContacts'),
  metricGroups: document.getElementById('metricGroups'),
  metricProcessed: document.getElementById('metricProcessed'),
  metricValid: document.getElementById('metricValid'),
  metricUnique: document.getElementById('metricUnique'),
  metricDuplicates: document.getElementById('metricDuplicates'),
  metricInvalid: document.getElementById('metricInvalid'),
  metricExportSelected: document.getElementById('metricExportSelected'),
  contactSearchInput: document.getElementById('contactSearchInput'),
  statusFilterSelect: document.getElementById('statusFilterSelect'),
  groupFilterSelect: document.getElementById('groupFilterSelect'),
  btnSelectAllContacts: document.getElementById('btnSelectAllContacts'),
  btnDeselectAllContacts: document.getElementById('btnDeselectAllContacts'),
  btnCopySelected: document.getElementById('btnCopySelected'),
  contactsTableBody: document.getElementById('contactsTableBody'),
  txtModeSelect: document.getElementById('txtModeSelect'),
  btnExportTxt: document.getElementById('btnExportTxt'),
  btnExportXlsxSimple: document.getElementById('btnExportXlsxSimple'),
  btnExportXlsxDetailed: document.getElementById('btnExportXlsxDetailed'),
  btnExportCsvSimple: document.getElementById('btnExportCsvSimple'),
  btnExportCsvDetailed: document.getElementById('btnExportCsvDetailed'),
  toastBar: document.getElementById('toastBar'),
  toastText: document.getElementById('toastText')
};

let toastTimeout = null;

function showToast(message) {
  if (!dom.toastBar || !dom.toastText) return;
  dom.toastText.textContent = message;
  dom.toastBar.classList.add('is-visible');
  if (toastTimeout) clearTimeout(toastTimeout);
  toastTimeout = setTimeout(() => {
    dom.toastBar.classList.remove('is-visible');
  }, 3500);
}

function switchTab(tabName) {
  dom.navTabs.forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.tab === tabName);
  });
  dom.tabPanels.forEach((panel) => {
    panel.classList.toggle('is-active', panel.id === `panel-${tabName}`);
  });
}

async function persistState() {
  await setStorage({
    groupsCache: groupManager.groups,
    processedContacts: contactProcessor.exportSerializableState()
  });
}

function getScanOptions() {
  return {
    includeAllChats: false
  };
}

function updateDiagnosticText(scanRes) {
  if (!dom.scanDiagnostic) return;
  if (!scanRes || !scanRes.ok) {
    dom.scanDiagnostic.textContent = 'Aguardando carregamento da lista de conversas (#pane-side)...';
    return;
  }
  const totalRows = scanRes.totalRows || 0;
  const foundCount = (scanRes.groups || []).length;
  const tabNote = scanRes.groupsFilterActive ? ' · Filtro "Grupos" ativo' : '';
  dom.scanDiagnostic.textContent = `${totalRows} conversa(s) visível(is) no WhatsApp · ${foundCount} grupo(s) nesta leitura (${groupManager.groups.length} em sessão)${tabNote}`;
}

async function refreshConnectionAndGroups() {
  const statusRes = await sendToWhatsAppTab('GET_STATUS');
  updateConnectionUi(statusRes);

  const scanRes = await sendToWhatsAppTab('SCAN_GROUPS', getScanOptions());
  updateDiagnosticText(scanRes);

  if (scanRes && scanRes.ok) {
    groupManager.setGroups(scanRes.groups || []);
    await persistState();
    renderGroups();
    showToast(`${groupManager.groups.length} grupo(s) identificado(s) na sessão.`);
  } else if (scanRes && scanRes.status) {
    updateConnectionUi({ status: scanRes.status });
    showToast(scanRes.status.label || 'Conecte-se ao WhatsApp Web para listar grupos.');
  }
}

function updateConnectionUi(res) {
  const status = res?.status;
  dom.connDot.classList.remove('is-online', 'is-warning');

  if (status && status.connected) {
    dom.connDot.classList.add('is-online');
    dom.connText.textContent = status.label || 'Conectado ao WhatsApp Web';
  } else if (status && status.state === 'awaiting_login') {
    dom.connDot.classList.add('is-warning');
    dom.connText.textContent = 'Aguardando login (QR Code)';
  } else {
    dom.connText.textContent = res?.error || 'WhatsApp Web não detectado';
  }
}

function renderGroups() {
  const groups = groupManager.getFilteredGroups();
  const totalCount = groupManager.groups.length;
  const selectedCount = groupManager.getSelectedCount();

  dom.tabGroupsCount.textContent = String(totalCount);
  dom.selectedGroupsBadge.textContent = String(selectedCount);

  const prevAttachVal = dom.attachGroupSelect.value;
  dom.attachGroupSelect.replaceChildren();
  if (groupManager.groups.length === 0) {
    const opt = document.createElement('option');
    opt.value = '';
    opt.textContent = 'Nenhum grupo identificado ainda';
    dom.attachGroupSelect.appendChild(opt);
  } else {
    groupManager.groups.forEach((g) => {
      const opt = document.createElement('option');
      opt.value = g.id;
      opt.textContent = g.name;
      dom.attachGroupSelect.appendChild(opt);
    });
    if (prevAttachVal) dom.attachGroupSelect.value = prevAttachVal;
  }

  dom.groupListContainer.replaceChildren();

  if (groups.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    empty.textContent =
      totalCount === 0
        ? 'Nenhum grupo identificado ainda. Clique em Aba "Grupos" WA ou Varrer Lista para localizar seus grupos.'
        : 'Nenhum grupo corresponde à busca atual.';
    dom.groupListContainer.appendChild(empty);
    return;
  }

  groups.forEach((group) => {
    const item = document.createElement('div');
    item.className = `group-item${group.selected ? ' is-selected' : ''}`;

    const left = document.createElement('label');
    left.className = 'group-left';
    left.style.cursor = 'pointer';

    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.checked = group.selected;
    checkbox.addEventListener('change', async () => {
      groupManager.toggleGroup(group.id, checkbox.checked);
      await persistState();
      renderGroups();
    });

    const iconWrap = document.createElement('span');
    iconWrap.className = 'group-icon';
    iconWrap.setAttribute('aria-hidden', 'true');
    iconWrap.textContent = 'GR';
    iconWrap.style.fontSize = '10px';
    iconWrap.style.fontWeight = '700';

    const info = document.createElement('div');
    info.className = 'group-info';

    const nameEl = document.createElement('div');
    nameEl.className = 'group-name';
    nameEl.textContent = group.name;
    nameEl.title = group.name;

    const subEl = document.createElement('div');
    subEl.className = 'group-sub';
    const participantsLabel =
      typeof group.participantCount === 'number'
        ? `${group.participantCount} participantes`
        : 'Participantes não lidos';
    const withPhoneCount = (group.participants || []).filter((p) => Boolean(p.phone)).length;
    const savedNoPhoneCount = (group.participants || []).filter((p) => !p.phone && p.name).length;
    const contactNote =
      savedNoPhoneCount > 0
        ? `${withPhoneCount} tel. + ${savedNoPhoneCount} salvo(s)`
        : `${withPhoneCount} contato(s) com tel.`;
    const statusLabel = group.selected ? 'Selecionado' : 'Não selecionado';
    subEl.textContent = `${participantsLabel} · ${contactNote} · ${statusLabel}`;

    info.append(nameEl, subEl);
    left.append(checkbox, iconWrap, info);

    const right = document.createElement('div');
    right.className = 'group-actions-right';

    const openBtn = document.createElement('button');
    openBtn.type = 'button';
    openBtn.className = 'btn btn-secondary btn-sm';
    openBtn.textContent = 'Abrir';
    openBtn.title = 'Abrir este grupo no WhatsApp Web para visualizar Dados do Grupo';
    openBtn.addEventListener('click', async (ev) => {
      ev.stopPropagation();
      const res = await sendToWhatsAppTab('OPEN_GROUP_IN_WA', { groupName: group.name });
      if (!res || !res.ok) {
        showToast(res?.error || 'Não foi possível localizar o grupo na lista visível.');
      } else {
        setTimeout(async () => {
          await sendToWhatsAppTab('OPEN_GROUP_INFO_DRAWER');
        }, 350);
        showToast(`Grupo "${group.name}" aberto. Lendo contatos visíveis...`);
      }
    });

    right.appendChild(openBtn);
    item.append(left, right);
    dom.groupListContainer.appendChild(item);
  });
}

function renderResults() {
  const metrics = contactProcessor.getDashboardMetrics();
  dom.metricGroups.textContent = String(metrics.selectedGroupsCount);
  dom.metricProcessed.textContent = String(metrics.totalProcessed);
  dom.metricValid.textContent = String(metrics.totalValid);
  dom.metricUnique.textContent = String(metrics.totalUnique);
  dom.metricDuplicates.textContent = String(metrics.totalDuplicates);
  dom.metricInvalid.textContent = String(metrics.totalInvalid + metrics.totalReview);
  dom.metricExportSelected.textContent = String(metrics.selectedForExport);
  dom.tabResultsCount.textContent = String(metrics.totalUnique);

  const currentGroupFilter = contactProcessor.filters.groupFilter;
  dom.groupFilterSelect.replaceChildren();
  const allOpt = document.createElement('option');
  allOpt.value = 'ALL';
  allOpt.textContent = 'Todos os grupos';
  dom.groupFilterSelect.appendChild(allOpt);

  contactProcessor.getOriginGroupNames().forEach((gName) => {
    const opt = document.createElement('option');
    opt.value = gName;
    opt.textContent = gName;
    dom.groupFilterSelect.appendChild(opt);
  });
  dom.groupFilterSelect.value = currentGroupFilter;

  const rows = contactProcessor.getFilteredRecords();
  dom.contactsTableBody.replaceChildren();

  if (rows.length === 0) {
    const tr = document.createElement('tr');
    const td = document.createElement('td');
    td.colSpan = 5;
    td.style.textAlign = 'center';
    td.style.padding = '18px';
    td.style.color = '#64748b';
    td.textContent =
      contactProcessor.uniqueRecords.length === 0
        ? 'Nenhum contato com telefone visível processado. Abra um grupo e seus Dados do Grupo no WhatsApp Web.'
        : 'Nenhum registro corresponde aos filtros atuais.';
    tr.appendChild(td);
    dom.contactsTableBody.appendChild(tr);
    return;
  }

  rows.forEach((rec) => {
    const tr = document.createElement('tr');

    const tdSel = document.createElement('td');
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = rec.selected;
    cb.addEventListener('change', async () => {
      contactProcessor.toggleRecord(rec.id, cb.checked);
      await persistState();
      renderResults();
    });
    tdSel.appendChild(cb);

    const tdPhone = document.createElement('td');
    const phoneDiv = document.createElement('div');
    phoneDiv.className = 'mono';
    phoneDiv.style.fontWeight = '600';
    phoneDiv.textContent = rec.phone;
    tdPhone.appendChild(phoneDiv);

    if (rec.displayName && rec.displayName !== 'Não informado') {
      const nameDiv = document.createElement('div');
      nameDiv.style.fontSize = '10.5px';
      nameDiv.style.color = '#64748b';
      nameDiv.textContent = rec.displayName;
      tdPhone.appendChild(nameDiv);
    }

    const tdGroup = document.createElement('td');
    const groupText = document.createElement('div');
    groupText.textContent = rec.originGroups.join(', ');
    tdGroup.appendChild(groupText);
    if (rec.duplicateCount > 0) {
      const dupMeta = document.createElement('div');
      dupMeta.style.fontSize = '10.5px';
      dupMeta.style.color = '#b45309';
      dupMeta.textContent = `${rec.occurrences}x (${rec.duplicateCount} duplicidade${rec.duplicateCount > 1 ? 's' : ''})`;
      tdGroup.appendChild(dupMeta);
    }

    const tdStatus = document.createElement('td');
    const statusSpan = document.createElement('span');
    statusSpan.className = `status-text status-${rec.status}`;
    statusSpan.textContent = rec.statusLabel;
    statusSpan.title = rec.reason;
    tdStatus.appendChild(statusSpan);

    const tdRemove = document.createElement('td');
    const rmBtn = document.createElement('button');
    rmBtn.type = 'button';
    rmBtn.className = 'btn btn-secondary btn-sm';
    rmBtn.style.padding = '2px 6px';
    rmBtn.textContent = '×';
    rmBtn.title = 'Remover registro';
    rmBtn.addEventListener('click', async () => {
      contactProcessor.removeRecord(rec.id);
      await persistState();
      renderResults();
    });
    tdRemove.appendChild(rmBtn);

    tr.append(tdSel, tdPhone, tdGroup, tdStatus, tdRemove);
    dom.contactsTableBody.appendChild(tr);
  });
}

function parseAuthorizedContactsInput(rawText) {
  const lines = String(rawText || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const parsed = [];
  lines.forEach((line) => {
    const phoneMatch = line.match(/(?:\+|00)?\s*\d[\d\s().-]{7,18}\d/);
    if (!phoneMatch) return;
    const phone = phoneMatch[0].trim();
    const name = line
      .replace(phoneMatch[0], '')
      .replace(/[-–|;,]+/g, ' ')
      .trim();
    parsed.push({
      name,
      phone,
      sourceType: 'authorized_attachment'
    });
  });

  return parsed;
}

// =========================================================================
// EVENTOS DE INTERFACE
// =========================================================================

dom.navTabs.forEach((tabBtn) => {
  tabBtn.addEventListener('click', () => switchTab(tabBtn.dataset.tab));
});

dom.btnRefreshHeader.addEventListener('click', refreshConnectionAndGroups);
dom.btnRefreshGroups.addEventListener('click', refreshConnectionAndGroups);

dom.btnFilterWaGroups.addEventListener('click', async () => {
  const res = await sendToWhatsAppTab('CLICK_WA_GROUPS_TAB', getScanOptions());
  updateDiagnosticText(res);
  if (res && res.ok) {
    groupManager.setGroups(res.groups || []);
    await persistState();
    renderGroups();
    showToast(`Filtro Grupos ativado: ${groupManager.groups.length} grupo(s) identificado(s).`);
  } else {
    showToast(res?.error || 'Não foi possível ativar a aba Grupos no WhatsApp Web.');
  }
});

dom.btnAutoScrollGroups.addEventListener('click', async () => {
  dom.btnAutoScrollGroups.disabled = true;
  showToast('Varrendo a lista lateral do WhatsApp Web...');
  try {
    const res = await sendToWhatsAppTab('AUTO_SCROLL_GROUPS', getScanOptions());
    updateDiagnosticText(res);
    if (res && res.ok) {
      groupManager.setGroups(res.groups || []);
      await persistState();
      renderGroups();
      showToast(`Varredura concluída: ${groupManager.groups.length} grupo(s) acumulado(s).`);
    } else {
      showToast(res?.error || 'Conecte-se ao WhatsApp Web para varrer a lista.');
    }
  } finally {
    dom.btnAutoScrollGroups.disabled = false;
  }
});

dom.btnOpenGroupInfo.addEventListener('click', async () => {
  const res = await sendToWhatsAppTab('OPEN_GROUP_INFO_DRAWER');
  if (res && res.ok) {
    showToast('Painel "Dados do grupo" aberto. Role os participantes ou clique em "Ver tudo" e leia novamente.');
  } else {
    showToast(res?.error || 'Abra um grupo primeiro no WhatsApp Web.');
  }
});

dom.btnCloseSidebar.addEventListener('click', async () => {
  await sendToWhatsAppTab('CLOSE_SIDEBAR');
});

dom.btnReadActiveGroup.addEventListener('click', async () => {
  const res = await sendToWhatsAppTab('READ_ACTIVE_GROUP');
  if (!res || !res.ok || !res.activeGroup || !res.activeGroup.isGroup) {
    showToast('Abra um grupo no WhatsApp Web e exiba o painel "Dados do grupo".');
    return;
  }

  const active = res.activeGroup;
  const target = groupManager.attachParticipantsToGroup(
    `grp_${active.name}`,
    active.name,
    active.participants || []
  );
  target.selected = true;
  if (typeof active.participantCount === 'number') {
    target.participantCount = active.participantCount;
  }
  await persistState();
  renderGroups();

  const withPhone = (active.participants || []).filter((p) => Boolean(p.phone)).length;
  const savedOnly = (active.participants || []).filter((p) => !p.phone).length;
  showToast(
    `Grupo "${active.name}": ${withPhone} telefone(s) visível(is)${savedOnly > 0 ? ` + ${savedOnly} contato(s) salvo(s)` : ''}.`
  );
});

dom.groupSearchInput.addEventListener('input', (e) => {
  groupManager.setSearchQuery(e.target.value);
  renderGroups();
});

dom.btnSelectAllGroups.addEventListener('click', async () => {
  groupManager.selectAllVisible();
  await persistState();
  renderGroups();
});

dom.btnDeselectAllGroups.addEventListener('click', async () => {
  groupManager.deselectAll();
  await persistState();
  renderGroups();
});

dom.btnAttachContacts.addEventListener('click', async () => {
  const groupId = dom.attachGroupSelect.value;
  if (!groupId) {
    showToast('Identifique ou selecione um grupo primeiro.');
    return;
  }
  const targetGroup = groupManager.groups.find((g) => g.id === groupId);
  if (!targetGroup) return;

  const parsed = parseAuthorizedContactsInput(dom.attachContactsInput.value);
  if (parsed.length === 0) {
    showToast('Nenhum número válido encontrado nas linhas informadas.');
    return;
  }

  groupManager.attachParticipantsToGroup(targetGroup.id, targetGroup.name, parsed);
  targetGroup.selected = true;
  dom.attachContactsInput.value = '';
  await persistState();
  renderGroups();
  showToast(`${parsed.length} registro(s) vinculado(s) a "${targetGroup.name}".`);
});

dom.btnProcessSelected.addEventListener('click', async () => {
  const selectedGroups = groupManager.getSelectedGroups();
  if (selectedGroups.length === 0) {
    showToast('Selecione ao menos um grupo antes de processar.');
    return;
  }

  const metrics = contactProcessor.processSelectedGroups(selectedGroups);
  await persistState();
  renderResults();
  switchTab('results');

  if (metrics.totalProcessed === 0) {
    showToast(
      'Grupos selecionados ainda não possuem telefones visíveis lidos. Abra o grupo e clique em Abrir Dados -> Ler Contatos.'
    );
  } else {
    showToast(
      `Processado: ${metrics.totalUnique} único(s), ${metrics.totalDuplicates} duplicado(s) removido(s).`
    );
  }
});

dom.btnClearResults.addEventListener('click', async () => {
  contactProcessor.clearResults();
  await persistState();
  renderResults();
  showToast('Resultados limpos.');
});

dom.contactSearchInput.addEventListener('input', (e) => {
  contactProcessor.setFilter({ query: e.target.value });
  renderResults();
});

dom.statusFilterSelect.addEventListener('change', (e) => {
  contactProcessor.setFilter({ statusFilter: e.target.value });
  renderResults();
});

dom.groupFilterSelect.addEventListener('change', (e) => {
  contactProcessor.setFilter({ groupFilter: e.target.value });
  renderResults();
});

dom.btnSelectAllContacts.addEventListener('click', async () => {
  contactProcessor.selectAllFiltered();
  await persistState();
  renderResults();
});

dom.btnDeselectAllContacts.addEventListener('click', async () => {
  contactProcessor.deselectAll();
  await persistState();
  renderResults();
});

dom.btnCopySelected.addEventListener('click', async () => {
  const selected = contactProcessor.getSelectedForExport();
  if (selected.length === 0) {
    showToast('Selecione ao menos um contato para copiar.');
    return;
  }
  const text = selected.map((r) => r.phone).join('\n');
  try {
    await navigator.clipboard.writeText(text);
    showToast(`${selected.length} número(s) copiado(s).`);
  } catch {
    showToast('Não foi possível acessar a área de transferência.');
  }
});

dom.btnExportTxt.addEventListener('click', () => {
  const selected = contactProcessor.getSelectedForExport();
  if (selected.length === 0 && contactProcessor.uniqueRecords.length === 0) {
    showToast('Processe contatos antes de exportar.');
    return;
  }
  const mode = dom.txtModeSelect.value;

  if (mode === 'by_group') {
    const groups = contactProcessor.getOriginGroupNames();
    const res = exportByGroupTxt(
      contactProcessor.uniqueRecords,
      contactProcessor.allProcessedRecords,
      groups,
      true
    );
    showToast(`${res.length} arquivo(s) TXT gerado(s) por grupo.`);
    return;
  }

  const res = exportContactsToTxt(
    contactProcessor.uniqueRecords,
    contactProcessor.allProcessedRecords,
    {
      mode,
      onlyValid: mode === 'valid' || mode === 'unique',
      targetGroup: contactProcessor.filters.groupFilter
    }
  );
  showToast(`TXT exportado: ${res.count} número(s) em ${res.filename}`);
});

dom.btnExportXlsxSimple.addEventListener('click', () => {
  const selected = contactProcessor.getSelectedForExport();
  if (selected.length === 0) {
    showToast('Selecione ao menos um contato para exportar.');
    return;
  }
  const res = exportContactsToXlsx(selected, { detailLevel: 'simple' });
  showToast(`XLSX simples exportado (${res.count} registros).`);
});

dom.btnExportXlsxDetailed.addEventListener('click', () => {
  const selected = contactProcessor.getSelectedForExport();
  if (selected.length === 0) {
    showToast('Selecione ao menos um contato para exportar.');
    return;
  }
  const res = exportContactsToXlsx(selected, { detailLevel: 'detailed' });
  showToast(`XLSX detalhado exportado (${res.count} registros).`);
});

dom.btnExportCsvSimple.addEventListener('click', () => {
  const selected = contactProcessor.getSelectedForExport();
  if (selected.length === 0) {
    showToast('Selecione ao menos um contato para exportar.');
    return;
  }
  const res = exportContactsToCsv(selected, { detailLevel: 'simple' });
  showToast(`CSV simples exportado (${res.count} registros).`);
});

dom.btnExportCsvDetailed.addEventListener('click', () => {
  const selected = contactProcessor.getSelectedForExport();
  if (selected.length === 0) {
    showToast('Selecione ao menos um contato para exportar.');
    return;
  }
  const res = exportContactsToCsv(selected, { detailLevel: 'detailed' });
  showToast(`CSV detalhado exportado (${res.count} registros).`);
});

// Eventos em tempo real vindos do WhatsApp Web
subscribeToDomEvents(async (event) => {
  if (event.type === 'GROUPS_SCANNED' && event.payload?.ok) {
    updateDiagnosticText(event.payload);
    groupManager.setGroups(event.payload.groups || []);
    await persistState();
    renderGroups();
    updateConnectionUi({ status: event.payload.status });
  }
  if (event.type === 'ACTIVE_GROUP_UPDATED' && event.group) {
    groupManager.setGroups([event.group]);
    await persistState();
    renderGroups();
  }
});

(async function init() {
  const saved = await getStorage(['groupsCache', 'processedContacts']);
  if (Array.isArray(saved.groupsCache) && saved.groupsCache.length > 0) {
    groupManager.setGroups(saved.groupsCache);
  }
  if (saved.processedContacts) {
    contactProcessor.loadSavedState(saved.processedContacts);
  }
  renderGroups();
  renderResults();
  await refreshConnectionAndGroups();
})();
