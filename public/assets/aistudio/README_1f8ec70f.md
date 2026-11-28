# WA GROUP EXTRACTOR (Chrome Extension — Manifest V3)

Extensão Google Chrome Manifest V3 integrada visualmente ao WhatsApp Web (`https://web.whatsapp.com/`) para identificação e gerenciamento de grupos, seleção múltipla, normalização de telefones no padrão `+55DDNUMERO`, deduplicação entre grupos e exportação local em **TXT**, **XLSX** e **CSV**.

## Instalação no Google Chrome

1. Extraia a pasta `extension/` (ou o pacote ZIP baixado).
2. Abra `chrome://extensions` no Google Chrome.
3. Ative o **Modo do desenvolvedor** (canto superior direito).
4. Clique em **Carregar sem compactação** (*Load unpacked*) e selecione a pasta que contém o arquivo `manifest.json`.
5. Abra `https://web.whatsapp.com/`, faça login normalmente via QR Code e clique no botão flutuante **WA GROUP EXTRACTOR** (canto inferior direito).

## Privacidade, Segurança e Limitações Técnicas

- **Processamento 100% local:** Nenhum dado é enviado para servidores externos. Tudo roda localmente no navegador com `chrome.storage.local`.
- **Zero credenciais:** A extensão não solicita senha do WhatsApp nem intercepta tokens privados.
- **Compatibilidade com o WhatsApp Web:** O WhatsApp Web utiliza lista virtualizada (`#pane-side`) e aplica proteções de privacidade sobre números ocultos de participantes em grupos. Por política de segurança e conformidade:
  - A extensão lê exclusivamente grupos e contatos visíveis/exibidos na interface autorizada da sessão do usuário (lista lateral, cabeçalho do grupo ativo e painel *Dados do grupo* quando aberto pelo usuário).
  - Não injeta hooks em objetos internos privados do WhatsApp nem executa bypass de privacidade.
  - Caso um grupo tenha muitos participantes ou ocultação de número pela plataforma, é possível abrir o painel *Dados do grupo* no próprio WhatsApp Web ou vincular registros autorizados diretamente ao grupo selecionado na aba **Grupos**.
