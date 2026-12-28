# Clareza

MVP de análise de extratos fictícios em Next.js, TypeScript e Tailwind CSS. As rotas de sessão e de análise usam Vercel Functions. O projeto usa o SDK oficial `@google/genai` e o modelo estável `gemini-3.5-flash-lite`, com texto disponível no plano gratuito para projetos elegíveis. [Modelo](https://aistudio.google.com/docs/models/gemini-3.5-flash-lite) · [Preços](https://aistudio.google.com/docs/pricing#gemini-3.5-flash-lite)

**Use exclusivamente documentos fictícios.** O Google pode usar entradas e saídas do plano gratuito para melhorar seus produtos. [Termos do Gemini](https://aistudio.google.com/docs/terms)

## Configuração local

Use Node.js 24. Copie `.env.example` para `.env.local` e preencha as variáveis abaixo. Gere um segredo de sessão com `node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"`.

| Variável | Valor |
| --- | --- |
| `GEMINI_API_KEY` | Chave do projeto elegível no [Google AI Studio](https://aistudio.google.com/api-keys). Mantenha o projeto no plano gratuito. |
| `GEMINI_MODEL` | `gemini-3.5-flash-lite`. Pode ser substituído por outro modelo estável Flash ou Flash-Lite disponível no projeto. |
| `APP_ACCESS_PASSWORD` | Senha de acesso compartilhada com as pessoas autorizadas, com pelo menos 12 caracteres. |
| `SESSION_SECRET` | Segredo aleatório de pelo menos 32 caracteres, diferente da senha. |

```sh
npm ci
npm run dev
```

Acesse `http://localhost:3000` e entre com a senha de acesso. **Usar exemplo de 3 meses** adiciona um CSV fictício de setembro a novembro de 2026, incluindo gastos de delivery, assinaturas e compras.

## Testes

```sh
npm run typecheck
npm test
npm run build
```

Com o aplicativo em execução e a chave configurada no servidor, rode `npm run test:gemini` para o teste curto ou `npm run test:gemini:large` para verificar 919 lançamentos fictícios de três meses. Os testes usam o Gemini real e conferem os totais. O teste maior também verifica a meta de delivery. Use `TEST_BASE_URL` para testar um deploy autorizado.

## Publicação na Vercel

1. Abra o terminal na pasta do projeto, entre na sua conta e vincule a pasta a um projeto. Use um nome disponível no seu escopo. Se o projeto já existir, pule a criação. [Login](https://vercel.com/docs/cli/login) · [Criar projeto](https://vercel.com/docs/cli/project#create) · [Vincular pasta](https://vercel.com/docs/cli/link)

   ```powershell
   npx.cmd vercel@latest login
   npx.cmd vercel@latest project create clareza-financeira
   npx.cmd vercel@latest link
   ```

2. No projeto, confirme **Next.js**, **Node.js 24.x** e **Fluid compute**. Use o comando de build do projeto, `npm run build`. A duração máxima de cada função de análise é de 90 segundos, com timeout do Gemini de 65 segundos. Enquanto isso, cada lote e o relatório final seguem em requisições próprias. [Next.js na Vercel](https://vercel.com/docs/frameworks/full-stack/nextjs) · [Versões Node.js](https://vercel.com/docs/functions/runtimes/node-js/node-js-versions) · [Limites de funções](https://vercel.com/docs/functions/limitations)
3. Em **Settings → Environment Variables**, cadastre as quatro variáveis acima em **Production**. Classifique `GEMINI_API_KEY`, `APP_ACCESS_PASSWORD` e `SESSION_SECRET` como **Secret**, e `GEMINI_MODEL` como **Config**. Use uma chave Gemini do projeto gratuito e uma senha própria para a publicação. Gere o segredo com o comando da configuração local. [Variáveis Secret e Config](https://vercel.com/docs/environment-variables/sensitive-environment-variables)
4. Publique com `npx.cmd vercel@latest deploy --prod`. No painel, copie o **domínio de produção** em **Settings → Domains**. A Vercel hospeda o site e o backend. Seu computador pode ficar desligado após publicar. [Deploy de produção](https://vercel.com/docs/cli/deploy#prod)
5. Abra o domínio de produção em outro dispositivo ou rede, entre com a senha do Clareza e rode o exemplo de três meses. Com **Standard Protection**, você pode compartilhar o domínio de produção com o acesso controlado pela senha do app. Se escolher **All Deployments**, cada pessoa também precisará passar pela proteção configurada na Vercel. [Deployment Protection](https://vercel.com/docs/deployment-protection)

A aplicação limita requisições por sessão, IP e instância. O projeto do Gemini aplica suas próprias cotas. Para proteger o login entre diferentes instâncias, a Vercel permite configurar uma regra WAF para requisições a `/api/session`. [Cotas do Gemini](https://aistudio.google.com/docs/rate-limits) · [Rate limit da Vercel WAF](https://vercel.com/docs/vercel-firewall/vercel-waf/rate-limiting)

## Processamento

- O navegador extrai PDF com texto selecionável, CSV, OFX e XLSX, incluindo múltiplas abas. Ao escolher **Analisar extratos**, PDFs protegidos e planilhas XLSX com criptografia Agile compatível pedem a senha de abertura no navegador. Cada arquivo pode ter uma senha diferente, usada somente na leitura local. PDF digitalizado e XLS legado precisam ser exportados em formato aceito antes do uso.
- A seleção aceita até 8 arquivos, 16 MB por arquivo, 64 MB no total, 240 páginas por PDF e 96 lotes de até 64 linhas e 20.000 bytes de texto cada. O limite teórico é de 6.144 linhas, incluindo cabeçalhos. A capacidade efetiva depende do comprimento das linhas e da cota do Gemini. Arquivos idênticos são detectados no navegador. Coincidências entre extratos podem exigir conferência.
- O Gemini identifica lançamentos, normaliza estabelecimentos e classifica despesas. O código valida o JSON com Zod e usa valores originais convertidos em centavos para somar entradas, despesas e resultados. Moedas aceitas são BRL, USD, EUR e GBP. Sem indicação de moeda, a aplicação assume BRL. Saídas e entradas por moeda não são convertidas. Transferências próprias e pagamentos de fatura identificados ficam fora do resultado.
- Os lotes assinados são devolvidos à memória da aba e verificados na consolidação. As linhas de origem ficam no navegador depois da leitura. A requisição final envia apenas os lançamentos assinados, com limite de 3,4 MB. O relatório recebe totais e agrupamentos calculados após a confirmação de todos os lotes. O código não usa armazenamento externo.
- O plano de cortes simula reduções de 70% em delivery, 50% em alimentação fora e assinaturas, 40% em lazer e 30% em compras. Os valores vêm dos gastos observados, ficam separados por moeda e são estimativas brutas antes de gastos de substituição. O iFood aparece entre os estabelecimentos de delivery quando identificado. A tabela do relatório pode ser buscada, paginada e impressa.
- Em falhas temporárias, a aba conserva os lotes concluídos para retomar a análise. Recarregar a página encerra o trabalho em memória. O cookie de acesso é HttpOnly, SameSite Strict, seguro na Vercel e expira em oito horas.
