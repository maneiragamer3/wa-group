import React, { useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  ChevronRight,
  Copy,
  Download,
  FileSpreadsheet,
  FileText,
  Layers,
  Minimize2,
  Play,
  RefreshCw,
  Search,
  Square,
  Upload,
  UserPlus,
  Users
} from 'lucide-react';
import {
  exportCsvContacts,
  exportTxtContacts,
  exportXlsxContacts,
  parseTxtContactsForGroupAdd,
  processAndDeduplicate,
  UniqueContactRecord,
  WhatsAppGroupItem
} from '../utils/phoneEngine';

type WaScreen = 'chats' | 'group_info' | 'add_member';
type OverlayTab = 'groups' | 'results' | 'add' | 'export';

interface AddReportItem {
  phone: string;
  name: string;
  outcome: 'Adicionado' | 'Convite privado' | 'Não adicionado';
  reason: string;
}

const INITIAL_WA_GROUPS: WhatsAppGroupItem[] = [
  {
    id: 'grp_vendas_2026',
    name: 'Turma Vendas 2026',
    participantCount: 148,
    selected: true,
    participants: [
      { name: '', phone: '+55 11 99876-5432', sourceType: 'accessibility_node' },
      { name: '', phone: '(21) 98123-4567', sourceType: 'accessibility_node' },
      { name: 'Mariana Costa', phone: '48 99102-3344', sourceType: 'contacts_contract' },
      { name: 'Carlos Agenda', phone: '', sourceType: 'saved_no_phone' },
      { name: '', phone: '+55 31 98455-1290', sourceType: 'accessibility_node' },
      { name: '', phone: '11912345678', sourceType: 'accessibility_node' }
    ]
  },
  {
    id: 'grp_fornecedores_sp',
    name: 'Fornecedores SP',
    participantCount: 92,
    selected: true,
    participants: [
      { name: '', phone: '+55 11 99876-5432', sourceType: 'accessibility_node' }, // duplicado proposital
      { name: '', phone: '+55 19 99741-8820', sourceType: 'accessibility_node' },
      { name: '', phone: '11 3254-8890', sourceType: 'accessibility_node' }, // fixo válido
      { name: 'Roberto', phone: '98812-0011', sourceType: 'accessibility_node' } // sem DDD (inválido)
    ]
  },
  {
    id: 'grp_imoveis',
    name: 'Networking Imóveis',
    participantCount: 64,
    selected: false,
    participants: [
      { name: '', phone: '+55 41 99654-7711', sourceType: 'accessibility_node' },
      { name: '', phone: '+55 51 99210-4455', sourceType: 'accessibility_node' },
      { name: '', phone: '+1 415 555 0198', sourceType: 'accessibility_node' }
    ]
  },
  {
    id: 'grp_vip_sul',
    name: 'Clientes VIP Sul',
    participantCount: 41,
    selected: false,
    participants: [
      { name: '', phone: '+55 48 99102-3344', sourceType: 'accessibility_node' },
      { name: '', phone: '+55 47 99988-2211', sourceType: 'accessibility_node' }
    ]
  }
];

const DEFAULT_TXT_QUEUE = `+5511987654321
Marcos - 21 97766-5544
48991234567
988112233`;

interface AndroidOverlaySimulatorProps {
  externalToast: (msg: string) => void;
}

export const AndroidOverlaySimulator: React.FC<AndroidOverlaySimulatorProps> = ({ externalToast }) => {
  const [waScreen, setWaScreen] = useState<WaScreen>('chats');
  const [activeWaGroupId, setActiveWaGroupId] = useState<string>('grp_vendas_2026');
  const [overlayOpen, setOverlayOpen] = useState<boolean>(true);
  const [overlayTab, setOverlayTab] = useState<OverlayTab>('groups');

  const [groups, setGroups] = useState<WhatsAppGroupItem[]>(INITIAL_WA_GROUPS);
  const [scannedGroupIds, setScannedGroupIds] = useState<Set<string>>(
    () => new Set(['grp_vendas_2026', 'grp_fornecedores_sp'])
  );
  const [accessibilityHint, setAccessibilityHint] = useState<string>(
    'AccessibilityService conectado a com.whatsapp'
  );

  const [uniqueRecords, setUniqueRecords] = useState<UniqueContactRecord[]>(() => {
    const initialQueue = INITIAL_WA_GROUPS.filter((g) => g.selected).flatMap((g) =>
      g.participants.map((p, idx) => ({
        id: `${g.id}_${idx}`,
        phone: p.phone,
        name: p.name,
        groupId: g.id,
        groupName: g.name
      }))
    );
    return processAndDeduplicate(initialQueue).uniqueRecords;
  });
  const [stats, setStats] = useState(() => {
    const initialQueue = INITIAL_WA_GROUPS.filter((g) => g.selected).flatMap((g) =>
      g.participants.map((p, idx) => ({
        id: `${g.id}_${idx}`,
        phone: p.phone,
        name: p.name,
        groupId: g.id,
        groupName: g.name
      }))
    );
    return processAndDeduplicate(initialQueue).stats;
  });

  const [resultFilter, setResultFilter] = useState<'all' | 'valid' | 'duplicates' | 'review'>('all');
  const [resultSearch, setResultSearch] = useState('');

  const [addTargetGroupId, setAddTargetGroupId] = useState<string>('grp_vendas_2026');
  const [txtInput, setTxtInput] = useState<string>(DEFAULT_TXT_QUEUE);
  const [stabilityPreset, setStabilityPreset] = useState<'balanced' | 'ultra'>('balanced');
  const [sendPrivateInvite, setSendPrivateInvite] = useState<boolean>(true);
  const [isAdding, setIsAdding] = useState<boolean>(false);
  const [addProgress, setAddProgress] = useState<{ current: number; total: number; currentPhone: string; step: string }>({
    current: 0,
    total: 0,
    currentPhone: '',
    step: ''
  });
  const [addReport, setAddReport] = useState<AddReportItem[]>([]);
  const abortAddRef = useRef<boolean>(false);
  const txtFileRef = useRef<HTMLInputElement>(null);

  const activeWaGroup = useMemo(
    () => groups.find((g) => g.id === activeWaGroupId) || groups[0],
    [groups, activeWaGroupId]
  );

  const parsedTxtQueue = useMemo(() => parseTxtContactsForGroupAdd(txtInput), [txtInput]);

  const filteredResults = useMemo(() => {
    const q = resultSearch.trim().toLowerCase();
    return uniqueRecords.filter((rec) => {
      if (resultFilter === 'valid' && rec.status !== 'valid') return false;
      if (resultFilter === 'duplicates' && !rec.isDuplicate) return false;
      if (resultFilter === 'review' && rec.status !== 'review' && rec.status !== 'invalid') return false;
      if (q) {
        return (
          rec.phone.toLowerCase().includes(q) ||
          rec.displayName.toLowerCase().includes(q) ||
          rec.originGroups.some((g) => g.toLowerCase().includes(q))
        );
      }
      return true;
    });
  }, [uniqueRecords, resultFilter, resultSearch]);

  const handleReadCurrentScreen = () => {
    if (waScreen === 'chats') {
      setScannedGroupIds(new Set(groups.map((g) => g.id)));
      setAccessibilityHint(`${groups.length} grupos lidos na lista nativa do WhatsApp`);
      externalToast(`AccessibilityService leu ${groups.length} grupos na tela do WhatsApp.`);
      return;
    }

    if (waScreen === 'group_info' && activeWaGroup) {
      setScannedGroupIds((prev) => new Set([...prev, activeWaGroup.id]));
      setGroups((prev) =>
        prev.map((g) => (g.id === activeWaGroup.id ? { ...g, selected: true } : g))
      );
      const telCount = activeWaGroup.participants.filter((p) => Boolean(p.phone)).length;
      setAccessibilityHint(`Lido "${activeWaGroup.name}": ${telCount} telefones visíveis`);
      externalToast(`Grupo "${activeWaGroup.name}" capturado via AccessibilityNodeInfo.`);
    }
  };

  const handleProcessSelected = () => {
    const selected = groups.filter((g) => g.selected);
    if (selected.length === 0) {
      externalToast('Selecione ao menos um grupo no painel sobreposto.');
      return;
    }

    const rawQueue = selected.flatMap((g) =>
      g.participants.map((p, idx) => ({
        id: `${g.id}_${idx}`,
        phone: p.phone,
        name: p.name,
        groupId: g.id,
        groupName: g.name
      }))
    );

    const processed = processAndDeduplicate(rawQueue);
    setUniqueRecords(processed.uniqueRecords);
    setStats(processed.stats);
    setOverlayTab('results');
    externalToast(
      `Processado: ${processed.stats.totalUnique} único(s), ${processed.stats.totalDuplicates} duplicado(s) removido(s).`
    );
  };

  const handleCopyResults = async () => {
    const selected = uniqueRecords.filter((r) => r.selected && r.hasPhone);
    if (selected.length === 0) {
      externalToast('Nenhum número válido selecionado para copiar.');
      return;
    }
    try {
      await navigator.clipboard.writeText(selected.map((r) => r.phone).join('\n'));
      externalToast(`${selected.length} número(s) copiado(s) para a área de transferência.`);
    } catch {
      externalToast('Não foi possível acessar a área de transferência.');
    }
  };

  const handleStartAddSimulation = async () => {
    if (isAdding) return;
    if (parsedTxtQueue.length === 0) {
      externalToast('Informe ao menos um número no campo .txt.');
      return;
    }

    const targetGroup = groups.find((g) => g.id === addTargetGroupId) || groups[0];
    setActiveWaGroupId(targetGroup.id);
    setWaScreen('add_member');
    setIsAdding(true);
    abortAddRef.current = false;
    setAddReport([]);

    const stepDelay = stabilityPreset === 'ultra' ? 950 : 650;

    for (let i = 0; i < parsedTxtQueue.length; i += 1) {
      if (abortAddRef.current) break;
      const item = parsedTxtQueue[i];

      setAddProgress({
        current: i + 1,
        total: parsedTxtQueue.length,
        currentPhone: item.phone,
        step: `Simulando toque humano (dispatchGesture) para ${item.phone}`
      });

      await new Promise((r) => setTimeout(r, stepDelay));
      if (abortAddRef.current) break;

      let reportItem: AddReportItem;
      if (!item.validForSearch) {
        reportItem = {
          phone: item.phone,
          name: item.name,
          outcome: 'Não adicionado',
          reason: item.invalidReason
        };
      } else if (item.digits.endsWith('5544')) {
        reportItem = sendPrivateInvite
          ? {
              phone: item.phone,
              name: item.name,
              outcome: 'Convite privado',
              reason: 'Restrição de privacidade — convite enviado via toque'
            }
          : {
              phone: item.phone,
              name: item.name,
              outcome: 'Não adicionado',
              reason: 'Restrição de privacidade do contato'
            };
      } else {
        reportItem = {
          phone: item.phone,
          name: item.name,
          outcome: 'Adicionado',
          reason: `Adicionado em ${targetGroup.name}`
        };
      }

      setAddReport((prev) => [...prev, reportItem]);
    }

    setIsAdding(false);
    setAddProgress((p) => ({
      ...p,
      step: abortAddRef.current ? 'Interrompido com checkpoint salvo.' : 'Ciclo finalizado com segurança.'
    }));
    externalToast('Simulação de adição via AccessibilityService concluída.');
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
      {/* Coluna Esquerda: Controles do Cenário & Comportamento Android */}
      <div className="lg:col-span-5 flex flex-col justify-between bg-white border border-slate-200 rounded-2xl p-6">
        <div className="space-y-6">
          <div>
            <p className="text-xs font-medium text-blue-700 tracking-wide">
              Simulador ao vivo · Android 14 / com.whatsapp
            </p>
            <h2 className="mt-1.5 text-2xl font-bold text-slate-900 tracking-tight text-balance">
              Interface flutuante sobre o WhatsApp oficial da Google Play
            </h2>
            <p className="mt-3 text-sm text-slate-600 leading-relaxed">
              No Android, seu app desenha uma bolha arrastável e um painel translúcido diretamente acima do WhatsApp oficial usando{' '}
              <code className="text-xs bg-slate-100 px-1.5 py-0.5 rounded text-slate-800">WindowManager</code>. Ao lado, teste todas as abas da sua extensão adaptadas para o toque em uma mão.
            </p>
          </div>

          {/* Controle do que aparece no WhatsApp ao fundo */}
          <div className="pt-4 border-t border-slate-100 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-900">
                Tela do WhatsApp oficial (ao fundo)
              </span>
              <span className="text-xs text-slate-500 tabular-nums">
                {waScreen === 'chats'
                  ? 'Lista de conversas'
                  : waScreen === 'group_info'
                  ? 'Dados do grupo'
                  : 'Adicionar membro'}
              </span>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => setWaScreen('chats')}
                className={`px-3 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap ${
                  waScreen === 'chats'
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                }`}
              >
                Conversas
              </button>
              <button
                type="button"
                onClick={() => setWaScreen('group_info')}
                className={`px-3 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap ${
                  waScreen === 'group_info'
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                }`}
              >
                Dados do Grupo
              </button>
              <button
                type="button"
                onClick={() => setWaScreen('add_member')}
                className={`px-3 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap ${
                  waScreen === 'add_member'
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                }`}
              >
                Adicionar
              </button>
            </div>
          </div>

          {/* Controle do Overlay Flutuante */}
          <div className="pt-4 border-t border-slate-100 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-900">
                Estado da sobreposição (Overlay)
              </span>
              <span className="text-xs text-slate-500">
                {overlayOpen ? 'Painel aberto (62% inferior)' : 'Minimizado em bolha'}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setOverlayOpen(false)}
                className={`px-3 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap ${
                  !overlayOpen
                    ? 'bg-blue-700 text-white border-blue-700'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                }`}
              >
                Minimizar para Bolha
              </button>
              <button
                type="button"
                onClick={() => setOverlayOpen(true)}
                className={`px-3 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap ${
                  overlayOpen
                    ? 'bg-blue-700 text-white border-blue-700'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                }`}
              >
                Expandir Painel
              </button>
            </div>
          </div>
        </div>

        {/* Nota técnica limpa sem bordas grossas */}
        <div className="mt-6 pt-4 border-t border-slate-100 text-xs text-slate-600 space-y-1.5">
          <p className="font-semibold text-slate-900">Por que funciona no WhatsApp da Google Play?</p>
          <p className="leading-relaxed">
            O serviço <code className="text-slate-800">AccessibilityService</code> enxerga os textos e botões exibidos na tela do aplicativo oficial e executa gestos de rolagem e toque sem modificar nenhum arquivo do WhatsApp.
          </p>
        </div>
      </div>

      {/* Coluna Direita: Mockup Smartphone Android com WhatsApp Oficial + Overlay Sobreposto */}
      <div className="lg:col-span-7 flex items-center justify-center bg-slate-100 border border-slate-200 rounded-2xl p-6 sm:p-8">
        <div className="relative w-[360px] max-w-full h-[710px] bg-slate-950 rounded-[42px] p-2.5 shadow-2xl border border-slate-800 select-none">
          {/* Speaker / Camera Notch */}
          <div className="absolute top-3.5 left-1/2 -translate-x-1/2 w-24 h-5 bg-slate-950 rounded-full z-40 flex items-center justify-end pr-2.5">
            <span className="w-2.5 h-2.5 rounded-full bg-slate-800 border border-slate-700" />
          </div>

          {/* Tela do Android */}
          <div className="relative w-full h-full bg-white rounded-[33px] overflow-hidden flex flex-col">
            {/* Android Status Bar */}
            <div className="h-8 px-5 pt-1 bg-[#075E54] text-white flex items-center justify-between text-[11px] font-medium shrink-0">
              <span className="tabular-nums">16:30</span>
              <span className="text-[10px] opacity-90">5G · 88%</span>
            </div>

            {/* ======================================================= */}
            {/* CAMADA DE FUNDO: WHATSAPP OFICIAL ANDROID (GOOGLE PLAY) */}
            {/* ======================================================= */}
            <div className="flex-1 bg-[#F7F8FA] flex flex-col overflow-hidden relative">
              {/* Header do WhatsApp Nativo */}
              {waScreen === 'chats' && (
                <>
                  <div className="bg-[#075E54] text-white px-4 py-3 flex items-center justify-between shrink-0">
                    <span className="text-base font-semibold tracking-tight">WhatsApp</span>
                    <div className="flex items-center gap-3 text-xs opacity-90">
                      <Search className="w-4 h-4" />
                    </div>
                  </div>

                  {/* Filtros nativos do WhatsApp Android */}
                  <div className="px-3 py-2 bg-white border-b border-slate-100 flex items-center gap-2 text-xs shrink-0">
                    <span className="px-2.5 py-1 rounded-full bg-slate-100 text-slate-600 font-medium">Todas</span>
                    <span className="px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-800 font-semibold">Grupos</span>
                    <span className="px-2.5 py-1 rounded-full bg-slate-100 text-slate-600 font-medium">Não lidas</span>
                  </div>

                  <div className="flex-1 overflow-y-auto bg-white divide-y divide-slate-100">
                    {groups.map((grp) => (
                      <button
                        key={grp.id}
                        type="button"
                        onClick={() => {
                          setActiveWaGroupId(grp.id);
                          setWaScreen('group_info');
                        }}
                        className="w-full px-3.5 py-3 flex items-center gap-3 hover:bg-slate-50 text-left transition-colors"
                      >
                        <div className="w-10 h-10 rounded-full bg-emerald-50 border border-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
                          <Users className="w-5 h-5" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-sm font-semibold text-slate-900 truncate">{grp.name}</span>
                            <span className="text-[10px] text-slate-400 tabular-nums shrink-0">16:12</span>
                          </div>
                          <p className="text-xs text-slate-500 truncate mt-0.5 tabular-nums">
                            {grp.participantCount} participantes · Toque para abrir Dados
                          </p>
                        </div>
                      </button>
                    ))}
                  </div>
                </>
              )}

              {waScreen === 'group_info' && activeWaGroup && (
                <>
                  <div className="bg-[#075E54] text-white px-3 py-3 flex items-center gap-2.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => setWaScreen('chats')}
                      className="p-1 rounded-full hover:bg-white/10"
                      aria-label="Voltar para conversas"
                    >
                      <ArrowLeft className="w-4 h-4" />
                    </button>
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-semibold truncate">{activeWaGroup.name}</div>
                      <div className="text-[11px] text-emerald-100 tabular-nums">
                        Grupo · {activeWaGroup.participantCount} participantes
                      </div>
                    </div>
                  </div>

                  <div className="flex-1 overflow-y-auto bg-white p-3 space-y-2">
                    <div className="text-[11px] font-semibold text-emerald-700 pb-1 border-b border-slate-100 tabular-nums">
                      Participantes visíveis na tela ({activeWaGroup.participants.length})
                    </div>
                    {activeWaGroup.participants.map((p, idx) => (
                      <div key={idx} className="flex items-center justify-between py-1.5 border-b border-slate-50">
                        <div className="min-w-0">
                          <div className="text-xs font-medium text-slate-900 font-mono tabular-nums truncate">
                            {p.phone || p.name}
                          </div>
                          {p.phone && p.name && (
                            <div className="text-[10px] text-slate-500 truncate">~ {p.name}</div>
                          )}
                          {!p.phone && (
                            <div className="text-[10px] text-amber-700">Contato salvo (sem número na tela)</div>
                          )}
                        </div>
                        <span className="text-[10px] text-slate-400">
                          {p.phone ? 'Visível' : 'Salvo'}
                        </span>
                      </div>
                    ))}
                  </div>
                </>
              )}

              {waScreen === 'add_member' && activeWaGroup && (
                <>
                  <div className="bg-[#075E54] text-white px-3 py-3 flex items-center gap-2.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => setWaScreen('chats')}
                      className="p-1 rounded-full hover:bg-white/10"
                      aria-label="Voltar"
                    >
                      <ArrowLeft className="w-4 h-4" />
                    </button>
                    <div className="min-w-0">
                      <div className="text-sm font-semibold truncate">Adicionar participantes</div>
                      <div className="text-[11px] text-emerald-100 truncate">{activeWaGroup.name}</div>
                    </div>
                  </div>

                  <div className="p-3 bg-white flex-1 space-y-3">
                    <div className="px-3 py-2 bg-slate-100 rounded-lg text-xs text-slate-700 font-mono tabular-nums flex items-center justify-between">
                      <span>{addProgress.currentPhone || 'Aguardando busca...'}</span>
                      <Search className="w-3.5 h-3.5 text-slate-400" />
                    </div>

                    {addProgress.currentPhone ? (
                      <div className="p-3 border border-emerald-200 bg-emerald-50/50 rounded-xl flex items-center justify-between">
                        <div>
                          <div className="text-xs font-semibold text-slate-900 font-mono tabular-nums">
                            {addProgress.currentPhone}
                          </div>
                          <div className="text-[11px] text-emerald-700 mt-0.5">
                            {isAdding ? 'Toque simulado via dispatchGesture...' : 'Pronto'}
                          </div>
                        </div>
                        <span className="w-5 h-5 rounded bg-emerald-600 text-white flex items-center justify-center">
                          <Check className="w-3.5 h-3.5" />
                        </span>
                      </div>
                    ) : (
                      <div className="text-xs text-slate-500 text-center py-6">
                        Inicie a fila na aba <strong>Adicionar</strong> do painel sobreposto para ver o toque automático em ação.
                      </div>
                    )}
                  </div>
                </>
              )}

              {/* ======================================================= */}
              {/* CAMADA SOBREPOSTA: BOLHA FLUTUANTE (QUANDO MINIMIZADA)  */}
              {/* ======================================================= */}
              {!overlayOpen && (
                <button
                  type="button"
                  onClick={() => setOverlayOpen(true)}
                  className="absolute right-2.5 top-44 z-30 flex items-center gap-2 pl-2.5 pr-3 py-2 rounded-full bg-slate-900/95 text-white shadow-xl border border-white/15 hover:bg-blue-700 transition-colors cursor-pointer"
                  aria-label="Abrir painel sobreposto"
                >
                  <span className="w-6 h-6 rounded-full bg-blue-600 flex items-center justify-center shrink-0">
                    <Layers className="w-3.5 h-3.5 text-white" />
                  </span>
                  <span className="text-[11px] font-semibold whitespace-nowrap">WA Extractor</span>
                </button>
              )}

              {/* ======================================================= */}
              {/* CAMADA SOBREPOSTA: BOTTOM SHEET INTERATIVO (OVERLAY)    */}
              {/* ======================================================= */}
              {overlayOpen && (
                <div className="absolute inset-x-0 bottom-0 h-[66%] z-30 bg-white/95 backdrop-blur-md rounded-t-3xl shadow-[0_-12px_32px_rgba(15,23,42,0.22)] border-t border-slate-200 flex flex-col overflow-hidden">
                  {/* Drag Handle + Header compacto do Overlay */}
                  <div className="pt-2 pb-2 px-4 border-b border-slate-100 shrink-0">
                    <div className="w-9 h-1 bg-slate-300 rounded-full mx-auto mb-2" />
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-slate-900 truncate">
                          WA Group Extractor
                        </div>
                        <div className="text-[10px] text-slate-500 truncate">
                          {accessibilityHint}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setOverlayOpen(false)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-medium shrink-0"
                      >
                        <Minimize2 className="w-3 h-3" />
                        <span>Bolha</span>
                      </button>
                    </div>
                  </div>

                  {/* Navegação por abas otimizada para polegar */}
                  <div className="grid grid-cols-4 gap-1 p-1.5 bg-slate-100/80 border-b border-slate-200 shrink-0">
                    {(
                      [
                        { id: 'groups', label: `Grupos (${groups.length})` },
                        { id: 'results', label: `Lista (${uniqueRecords.length})` },
                        { id: 'add', label: 'Adicionar' },
                        { id: 'export', label: 'Exportar' }
                      ] as const
                    ).map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setOverlayTab(tab.id)}
                        className={`py-1.5 px-1 rounded-lg text-[10.5px] font-semibold transition-colors whitespace-nowrap truncate ${
                          overlayTab === tab.id
                            ? 'bg-slate-900 text-white shadow-sm'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>

                  {/* Conteúdo das Abas */}
                  <div className="flex-1 overflow-y-auto p-3 space-y-2.5">
                    {overlayTab === 'groups' && (
                      <>
                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={handleReadCurrentScreen}
                            className="flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-[11px] font-semibold whitespace-nowrap"
                          >
                            <RefreshCw className="w-3.5 h-3.5" />
                            <span>Ler Tela Atual</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setWaScreen('group_info');
                              externalToast('Abrindo Dados do grupo no WhatsApp...');
                            }}
                            className="flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-[11px] font-semibold whitespace-nowrap"
                          >
                            <Users className="w-3.5 h-3.5" />
                            <span>Abrir Dados</span>
                          </button>
                        </div>

                        <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl bg-white overflow-hidden">
                          {groups.map((grp) => {
                            const telCount = grp.participants.filter((p) => Boolean(p.phone)).length;
                            const isScanned = scannedGroupIds.has(grp.id);
                            return (
                              <div
                                key={grp.id}
                                className={`px-3 py-2 flex items-center justify-between gap-2 ${
                                  grp.selected ? 'bg-blue-50/60' : 'bg-white'
                                }`}
                              >
                                <label className="flex items-center gap-2.5 min-w-0 flex-1 cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={grp.selected}
                                    onChange={(e) =>
                                      setGroups((prev) =>
                                        prev.map((g) =>
                                          g.id === grp.id ? { ...g, selected: e.target.checked } : g
                                        )
                                      )
                                    }
                                    className="rounded border-slate-300 text-blue-700"
                                  />
                                  <div className="min-w-0">
                                    <div className="text-xs font-semibold text-slate-900 truncate">
                                      {grp.name}
                                    </div>
                                    <div className="text-[10px] text-slate-500 tabular-nums">
                                      {grp.participantCount} part. · {isScanned ? `${telCount} lidos` : 'Abrir p/ ler'}
                                    </div>
                                  </div>
                                </label>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setActiveWaGroupId(grp.id);
                                    setWaScreen('group_info');
                                  }}
                                  className="p-1 text-slate-400 hover:text-slate-700"
                                  aria-label={`Ver ${grp.name}`}
                                >
                                  <ChevronRight className="w-4 h-4" />
                                </button>
                              </div>
                            );
                          })}
                        </div>

                        <button
                          type="button"
                          onClick={handleProcessSelected}
                          className="w-full py-2.5 px-3 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold whitespace-nowrap"
                        >
                          Processar Grupos Selecionados
                        </button>
                      </>
                    )}

                    {overlayTab === 'results' && (
                      <>
                        <div className="grid grid-cols-3 gap-1.5 text-center">
                          <div className="bg-slate-50 border border-slate-200 rounded-lg py-1.5 px-1">
                            <div className="text-[10px] text-slate-500">Únicos</div>
                            <div className="text-sm font-bold text-slate-900 tabular-nums">{stats.totalUnique}</div>
                          </div>
                          <div className="bg-slate-50 border border-slate-200 rounded-lg py-1.5 px-1">
                            <div className="text-[10px] text-slate-500">Válidos</div>
                            <div className="text-sm font-bold text-emerald-700 tabular-nums">{stats.totalValid}</div>
                          </div>
                          <div className="bg-slate-50 border border-slate-200 rounded-lg py-1.5 px-1">
                            <div className="text-[10px] text-slate-500">Duplicados</div>
                            <div className="text-sm font-bold text-amber-700 tabular-nums">{stats.totalDuplicates}</div>
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5">
                          <input
                            type="search"
                            value={resultSearch}
                            onChange={(e) => setResultSearch(e.target.value)}
                            placeholder="Filtrar +55..."
                            className="flex-1 min-w-0 px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
                          />
                          <select
                            value={resultFilter}
                            onChange={(e) => setResultFilter(e.target.value as typeof resultFilter)}
                            className="px-2 py-1.5 text-[11px] bg-white border border-slate-200 rounded-lg text-slate-700"
                          >
                            <option value="all">Todos</option>
                            <option value="valid">Válidos</option>
                            <option value="duplicates">Duplicados</option>
                            <option value="review">Revisão</option>
                          </select>
                          <button
                            type="button"
                            onClick={handleCopyResults}
                            className="p-1.5 rounded-lg bg-slate-900 text-white hover:bg-slate-800 shrink-0"
                            title="Copiar selecionados"
                          >
                            <Copy className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        <div className="border border-slate-200 rounded-xl bg-white divide-y divide-slate-100 max-h-48 overflow-y-auto">
                          {filteredResults.map((rec) => (
                            <div key={rec.id} className="px-2.5 py-2 flex items-center justify-between gap-2">
                              <label className="flex items-center gap-2 min-w-0 flex-1 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={rec.selected}
                                  onChange={(e) =>
                                    setUniqueRecords((prev) =>
                                      prev.map((r) => (r.id === rec.id ? { ...r, selected: e.target.checked } : r))
                                    )
                                  }
                                  className="rounded border-slate-300 text-blue-700"
                                />
                                <div className="min-w-0">
                                  <div className="text-[11.5px] font-mono font-semibold text-slate-900 tabular-nums truncate">
                                    {rec.phone}
                                  </div>
                                  <div className="text-[10px] text-slate-500 truncate">
                                    {rec.originGroups.join(', ')}
                                    {rec.duplicateCount > 0 ? ` · ${rec.occurrences}x` : ''}
                                  </div>
                                </div>
                              </label>
                              <span
                                className={`text-[10px] font-semibold shrink-0 ${
                                  rec.status === 'valid'
                                    ? 'text-emerald-700'
                                    : rec.status === 'review'
                                    ? 'text-amber-700'
                                    : 'text-red-700'
                                }`}
                              >
                                {rec.statusLabel}
                              </span>
                            </div>
                          ))}
                        </div>
                      </>
                    )}

                    {overlayTab === 'add' && (
                      <>
                        <div className="space-y-2">
                          <select
                            value={addTargetGroupId}
                            onChange={(e) => setAddTargetGroupId(e.target.value)}
                            className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-800"
                          >
                            {groups.map((g) => (
                              <option key={g.id} value={g.id}>
                                Grupo: {g.name}
                              </option>
                            ))}
                          </select>

                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] text-slate-600 tabular-nums">
                              {parsedTxtQueue.length} contato(s) no .txt
                            </span>
                            <button
                              type="button"
                              onClick={() => txtFileRef.current?.click()}
                              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg"
                            >
                              <Upload className="w-3 h-3" />
                              <span>Carregar .txt</span>
                            </button>
                            <input
                              ref={txtFileRef}
                              type="file"
                              accept=".txt,.csv"
                              className="hidden"
                              onChange={async (e) => {
                                const file = e.target.files?.[0];
                                if (!file) return;
                                setTxtInput(await file.text());
                                e.target.value = '';
                              }}
                            />
                          </div>

                          <textarea
                            rows={3}
                            value={txtInput}
                            onChange={(e) => setTxtInput(e.target.value)}
                            className="w-full px-2.5 py-1.5 text-[11px] font-mono bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
                          />

                          <div className="grid grid-cols-2 gap-1.5">
                            <select
                              value={stabilityPreset}
                              onChange={(e) => setStabilityPreset(e.target.value as 'balanced' | 'ultra')}
                              className="px-2 py-1.5 text-[10.5px] bg-white border border-slate-200 rounded-lg text-slate-700"
                            >
                              <option value="balanced">Estável · 11–18s</option>
                              <option value="ultra">Ultra · 16–28s</option>
                            </select>
                            <label className="flex items-center gap-1.5 px-2 py-1.5 text-[10.5px] bg-slate-50 border border-slate-200 rounded-lg text-slate-700 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={sendPrivateInvite}
                                onChange={(e) => setSendPrivateInvite(e.target.checked)}
                              />
                              <span className="truncate">Convite privado</span>
                            </label>
                          </div>

                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              disabled={isAdding}
                              onClick={handleStartAddSimulation}
                              className="flex-1 flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-blue-700 hover:bg-blue-800 disabled:opacity-50 text-white text-xs font-semibold whitespace-nowrap"
                            >
                              <Play className="w-3.5 h-3.5" />
                              <span>{isAdding ? 'Executando...' : 'Iniciar Adição'}</span>
                            </button>
                            {isAdding && (
                              <button
                                type="button"
                                onClick={() => {
                                  abortAddRef.current = true;
                                }}
                                className="px-3 py-2 rounded-xl bg-red-50 text-red-700 border border-red-200 text-xs font-semibold"
                              >
                                <Square className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>

                          {addProgress.total > 0 && (
                            <div className="p-2 bg-slate-50 border border-slate-200 rounded-lg space-y-1">
                              <div className="flex items-center justify-between text-[10px] text-slate-600 tabular-nums">
                                <span className="truncate">{addProgress.step}</span>
                                <span className="font-semibold shrink-0">
                                  {addProgress.current}/{addProgress.total}
                                </span>
                              </div>
                              <div className="w-full h-1.5 bg-slate-200 rounded-full overflow-hidden">
                                <div
                                  className="h-full bg-blue-700 transition-all"
                                  style={{
                                    width: `${Math.round((addProgress.current / addProgress.total) * 100)}%`
                                  }}
                                />
                              </div>
                            </div>
                          )}

                          {addReport.length > 0 && (
                            <div className="border border-slate-200 rounded-xl bg-white divide-y divide-slate-100 max-h-28 overflow-y-auto">
                              {addReport.map((item, idx) => (
                                <div key={idx} className="px-2.5 py-1.5 flex items-center justify-between gap-2 text-[10.5px]">
                                  <span className="font-mono text-slate-800 tabular-nums truncate">{item.phone}</span>
                                  <span
                                    className={`font-semibold shrink-0 ${
                                      item.outcome === 'Adicionado'
                                        ? 'text-emerald-700'
                                        : item.outcome === 'Convite privado'
                                        ? 'text-blue-700'
                                        : 'text-red-700'
                                    }`}
                                    title={item.reason}
                                  >
                                    {item.outcome}
                                  </span>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      </>
                    )}

                    {overlayTab === 'export' && (
                      <div className="space-y-2">
                        <button
                          type="button"
                          onClick={() => {
                            const res = exportTxtContacts(uniqueRecords);
                            externalToast(`TXT baixado: ${res.count} número(s) em ${res.filename}`);
                          }}
                          className="w-full flex items-center justify-between px-3 py-2.5 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold"
                        >
                          <span className="flex items-center gap-2">
                            <FileText className="w-4 h-4" />
                            <span>Exportar TXT (Únicos +55)</span>
                          </span>
                          <Download className="w-4 h-4" />
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            const res = exportXlsxContacts(uniqueRecords, false);
                            externalToast(`XLSX simples baixado: ${res.count} registro(s).`);
                          }}
                          className="w-full flex items-center justify-between px-3 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold"
                        >
                          <span className="flex items-center gap-2">
                            <FileSpreadsheet className="w-4 h-4" />
                            <span>Excel Simples (.xlsx)</span>
                          </span>
                          <Download className="w-4 h-4" />
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            const res = exportXlsxContacts(uniqueRecords, true);
                            externalToast(`XLSX detalhado baixado: ${res.count} registro(s).`);
                          }}
                          className="w-full flex items-center justify-between px-3 py-2.5 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-slate-900 text-xs font-semibold"
                        >
                          <span className="flex items-center gap-2">
                            <FileSpreadsheet className="w-4 h-4 text-slate-600" />
                            <span>Excel Detalhado (.xlsx)</span>
                          </span>
                          <Download className="w-4 h-4 text-slate-500" />
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            const res = exportCsvContacts(uniqueRecords, true);
                            externalToast(`CSV UTF-8 BOM baixado: ${res.count} registro(s).`);
                          }}
                          className="w-full flex items-center justify-between px-3 py-2.5 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-slate-900 text-xs font-semibold"
                        >
                          <span className="flex items-center gap-2">
                            <UserPlus className="w-4 h-4 text-slate-600" />
                            <span>CSV Detalhado (UTF-8)</span>
                          </span>
                          <Download className="w-4 h-4 text-slate-500" />
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Android Gesture Navigation Bar */}
            <div className="h-5 bg-white border-t border-slate-100 flex items-center justify-center shrink-0">
              <div className="w-28 h-1 bg-slate-300 rounded-full" />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
