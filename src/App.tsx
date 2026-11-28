import { useState } from 'react';
import { Check, Copy, Download } from 'lucide-react';
import { AndroidOverlaySimulator } from './components/AndroidOverlaySimulator';
import { ANDROID_SOURCE_FILES, FEASIBILITY_MATRIX } from './data/androidBlueprint';
import { downloadProjectZip } from './utils/phoneEngine';

export default function App() {
  const [selectedFileId, setSelectedFileId] = useState<string>(ANDROID_SOURCE_FILES[2].id);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [toastMessage, setToastMessage] = useState<string>('');

  const showToast = (msg: string) => {
    setToastMessage(msg);
    window.setTimeout(() => {
      setToastMessage((curr) => (curr === msg ? '' : curr));
    }, 3600);
  };

  const activeFile =
    ANDROID_SOURCE_FILES.find((f) => f.id === selectedFileId) || ANDROID_SOURCE_FILES[0];

  const handleCopyCode = async () => {
    try {
      await navigator.clipboard.writeText(activeFile.content);
      setCopiedId(activeFile.id);
      showToast(`Código de ${activeFile.path.split('/').pop()} copiado.`);
      window.setTimeout(() => setCopiedId(null), 2000);
    } catch {
      showToast('Não foi possível copiar o código.');
    }
  };

  const handleDownloadKotlinZip = () => {
    downloadProjectZip(
      ANDROID_SOURCE_FILES.map((f) => ({ name: f.path, content: f.content })),
      'wa-extractor-android-kotlin.zip'
    );
    showToast('Pacote Kotlin (wa-extractor-android-kotlin.zip) baixado.');
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      {/* Top Bar Contract: 3 zonas (Brand | 3 nav links | 1 primary action) */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-6 py-3.5 flex items-center justify-between gap-8">
          <a
            href="#simulador"
            className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
          >
            WA Extractor Android
          </a>

          <nav
            aria-label="Navegação principal"
            className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600"
          >
            <a
              href="#simulador"
              className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
            >
              Simulador Overlay
            </a>
            <a
              href="#viabilidade"
              className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
            >
              Viabilidade Técnica
            </a>
            <a
              href="#kotlin"
              className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
            >
              Código Kotlin
            </a>
          </nav>

          <div className="shrink-0">
            <button
              type="button"
              onClick={handleDownloadKotlinZip}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Baixar Projeto Kotlin</span>
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-7xl w-full mx-auto px-6 py-10 space-y-16">
        {/* Seção 1: Simulador Interativo do Overlay Android sobre o WhatsApp Oficial */}
        <section id="simulador" className="scroll-mt-20">
          <AndroidOverlaySimulator externalToast={showToast} />
        </section>

        {/* Seção 2: Matriz de Viabilidade Técnica (Extensão Chrome -> Android Oficial Google Play) */}
        <section id="viabilidade" className="scroll-mt-20 space-y-6">
          <div className="max-w-3xl">
            <p className="text-xs font-medium text-blue-700">
              Análise de engenharia · WhatsApp Oficial (com.whatsapp)
            </p>
            <h2 className="mt-1 text-2xl font-bold text-slate-900 tracking-tight text-balance">
              Como cada recurso da extensão funciona no Android nativo
            </h2>
            <p className="mt-2 text-sm text-slate-600 leading-relaxed">
              É totalmente viável reproduzir sua extensão sobre o WhatsApp oficial baixado da Google Play Store sem root e sem modificar o APK do WhatsApp, substituindo a leitura de DOM por Acessibilidade e o Shadow DOM por janela flutuante do sistema.
            </p>
          </div>

          <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                    <th className="py-3.5 px-4">Recurso da Extensão</th>
                    <th className="py-3.5 px-4">Implementação Chrome (Atual)</th>
                    <th className="py-3.5 px-4">Equivalente Android Nativo</th>
                    <th className="py-3.5 px-4">Viabilidade</th>
                    <th className="py-3.5 px-4">Requisitos Práticos</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs text-slate-700">
                  {FEASIBILITY_MATRIX.map((row) => (
                    <tr key={row.module} className="hover:bg-slate-50/70 transition-colors">
                      <td className="py-3.5 px-4 font-semibold text-slate-900 align-top">
                        {row.module}
                      </td>
                      <td className="py-3.5 px-4 text-slate-600 align-top">{row.chromeVersion}</td>
                      <td className="py-3.5 px-4 font-medium text-slate-900 align-top">
                        {row.androidNative}
                      </td>
                      <td className="py-3.5 px-4 align-top whitespace-nowrap">
                        <span
                          className={`font-semibold ${
                            row.viability === 'Direta'
                              ? 'text-emerald-700'
                              : row.viability === 'Com permissão'
                              ? 'text-blue-700'
                              : 'text-amber-700'
                          }`}
                        >
                          {row.viability}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-slate-600 leading-relaxed align-top">
                        {row.notes}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* 3 pontos práticos essenciais de instalação no Android */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-2">
              <div className="text-xs font-semibold text-slate-900">
                01. Permissão de Sobreposição
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                O usuário concede uma única vez <em>Sobrepor a outros apps</em> (<code className="text-slate-800">ACTION_MANAGE_OVERLAY_PERMISSION</code>) para que a bolha e o painel apareçam em cima do WhatsApp.
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-2">
              <div className="text-xs font-semibold text-slate-900">
                02. Android 13, 14 e 15 (APK Direto)
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                Como a Google Play restringe automação em apps de terceiros, o APK é instalado diretamente. Antes de ativar a Acessibilidade, o usuário toca em <em>Permitir configurações restritas</em> nos detalhes do app.
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-2">
              <div className="text-xs font-semibold text-slate-900">
                03. Vantagem Nativa da Agenda
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                Enquanto a extensão pede upload de arquivo <code className="text-slate-800">.vcf</code> para descobrir números de contatos salvos, no Android a API <code className="text-slate-800">ContactsContract</code> resolve esses nomes automaticamente.
              </p>
            </div>
          </div>
        </section>

        {/* Seção 3: Código-Fonte Kotlin Base para Android Studio + Geração do APK */}
        <section id="kotlin" className="scroll-mt-20 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div className="max-w-2xl">
              <p className="text-xs font-medium text-blue-700">
                Projeto Gradle completo · Android Studio ou GitHub Actions
              </p>
              <h2 className="mt-1 text-2xl font-bold text-slate-900 tracking-tight text-balance">
                Como transformar este projeto no arquivo .APK para o celular
              </h2>
              <p className="mt-2 text-sm text-slate-600 leading-relaxed">
                O navegador web não possui o compilador do Android SDK embutido para gerar um binário <code className="text-slate-800">.apk</code> diretamente. Por isso, o pacote abaixo já vem com o projeto completo pronto para compilar em 1 minuto.
              </p>
            </div>
            <button
              type="button"
              onClick={handleDownloadKotlinZip}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Baixar Projeto Completo (.zip)</span>
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-2">
              <div className="text-xs font-semibold text-slate-900">
                Opção A · Sem instalar nada (GitHub Actions gera o .APK)
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                Extraia o <code className="text-slate-800">.zip</code> e envie os arquivos para um repositório gratuito no GitHub. O arquivo <code className="text-slate-800">.github/workflows/build-apk.yml</code> incluído compila na nuvem automaticamente e libera o download direto de <code className="text-slate-800">app-debug.apk</code> na aba Actions.
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-2">
              <div className="text-xs font-semibold text-slate-900">
                Opção B · Pelo computador (Android Studio)
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                Extraia o <code className="text-slate-800">.zip</code>, abra a pasta no Android Studio, aguarde o Gradle sincronizar e clique em <strong>Build &gt; Build Bundle(s) / APK(s) &gt; Build APK(s)</strong> para copiar o <code className="text-slate-800">.apk</code> para o seu Android.
              </p>
            </div>
          </div>

          <div className="bg-slate-950 border border-slate-800 rounded-2xl overflow-hidden text-slate-100">
            {/* Abas de Arquivos */}
            <div className="flex items-center justify-between gap-4 px-4 py-2.5 bg-slate-900 border-b border-slate-800 overflow-x-auto">
              <div className="flex items-center gap-1.5">
                {ANDROID_SOURCE_FILES.map((file) => {
                  const shortName = file.path.split('/').pop();
                  return (
                    <button
                      key={file.id}
                      type="button"
                      onClick={() => setSelectedFileId(file.id)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        selectedFileId === file.id
                          ? 'bg-blue-700 text-white'
                          : 'text-slate-400 hover:text-white hover:bg-slate-800'
                      }`}
                    >
                      {shortName}
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={handleCopyCode}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {copiedId === activeFile.id ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                    <span>Copiado</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copiar</span>
                  </>
                )}
              </button>
            </div>

            <div className="px-4 py-2.5 bg-slate-900/50 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
              <span className="font-mono text-slate-300">{activeFile.path}</span>
              <span>{activeFile.summary}</span>
            </div>

            <pre className="p-5 overflow-x-auto text-xs leading-relaxed font-mono text-slate-200 max-h-[480px]">
              <code>{activeFile.content}</code>
            </pre>
          </div>
        </section>
      </main>

      <footer className="border-t border-slate-200 bg-white">
        <div className="max-w-7xl mx-auto px-6 py-5 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-500">
          <span>WA Group Extractor · Arquitetura Android Overlay</span>
          <span>Processamento local sem envio externo de contatos</span>
        </div>
      </footer>

      {/* Notificação flutuante simples */}
      {toastMessage && (
        <div
          role="status"
          className="fixed bottom-5 right-5 z-50 px-4 py-2.5 rounded-xl bg-slate-900 text-white text-xs font-medium shadow-xl border border-slate-700"
        >
          {toastMessage}
        </div>
      )}
    </div>
  );
}
