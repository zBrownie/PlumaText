# Pluma — Detector, Limpador de Marcas e Humanizador de Texto

Aplicação Web (Next.js + PWA) e Desktop (Tauri) para detectar padrões típicos de texto gerado por IA, remover marcas d'água invisíveis e homóglifos Unicode, humanizar textos localmente ou via provedores de IA (BYOK) e traduzir com preservação de tom.

## Funcionalidades

- **Detector de padrões de IA (PT/EN)**: análise estatística local de clichês, estrutura, variação lexical e pontuação.
- **Limpador de marcas Unicode**: remoção de caracteres *zero-width*, controles bidirecionais, seletores/tags ocultos, espaços especiais, tipografia típica de IA e homóglifos cirílicos/gregos.
- **Humanizador híbrido**: modo offline gratuito direto no navegador/desktop ou via OpenAI, Anthropic (Claude), Google Gemini e Ollama (somente no app desktop).
- **Tradução editorial**: tradução com controle de tom via provedor de IA configurado.
- **PWA e Desktop**: instalável como Progressive Web App ou compilável como aplicativo nativo via Tauri.

## Pré-requisitos

- Node.js 20+ e npm
- Para build desktop (Tauri): Rust toolchain (`cargo` / `rustc`) e dependências nativas do Tauri

## Desenvolvimento e Scripts

```bash
# Instalar dependências
npm install

# Rodar servidor de desenvolvimento web
npm run dev

# Executar testes unitários
npm test

# Executar lint
npm run lint

# Build de produção web
npm run build
npm start
```

### Desktop (Tauri)

```bash
# Desenvolvimento desktop
npm run tauri:dev

# Gerar export estático para o Tauri
npm run tauri:prepare

# Gerar instalador desktop
npm run tauri:build
```

## Variáveis de Ambiente

- `ALLOWED_OLLAMA_HOSTS` (opcional): lista separada por vírgulas de hostnames adicionais permitidos para o cliente Ollama no servidor. Por padrão, apenas `localhost`, `127.0.0.1` e `::1` são aceitos.

## Privacidade e Chaves de API

- No modo offline, nenhuma informação sai do dispositivo.
- Ao usar provedores externos (OpenAI, Claude, Gemini), a chave informada é mantida apenas na sessão do navegador por padrão (ou salva localmente se o usuário optar por lembrar). Na versão web, as chamadas passam pelas rotas de API do próprio servidor Next.js até o provedor escolhido; no aplicativo desktop (Tauri), são enviadas diretamente do dispositivo.
