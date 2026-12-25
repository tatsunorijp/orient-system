# Orient System — Melhorias pendentes de prioridade média e baixa

**Status:** Backlog técnico — não implementado neste documento  
**Referência:** Phase 04.1 — Foundation Hardening & Staging Readiness  
**Commit de referência:** [`88fa78f`](https://github.com/tatsunorijp/orient-system/commit/88fa78f2575eca4fb41ce7fc3905da1e0698f15d)  
**Data da revisão de referência:** 25/12/2026

## 1. Objetivo e contexto

Registrar as melhorias de prioridade média (P2) e baixa (P3) identificadas nas revisões de qualidade do Orient System, para que possam ser retomadas conforme o sistema evoluir, sem interromper desnecessariamente o desenvolvimento das funcionalidades de negócio.

Na revisão da Phase 04.1, cinco das seis melhorias de alta prioridade foram consideradas implementadas. A suíte automatizada de integração real entre Backend e Manager foi adiada intencionalmente e possui especificação própria. Os workflows de Backend, Manager e validação local de staging passaram, com 249 testes aprovados. Esses resultados são a referência histórica deste backlog, não uma nova execução de testes.

A arquitetura atual deve ser preservada:

- Backend: TypeScript, Hono, Better Auth, Drizzle e Cloudflare D1, organizado como monólito modular.
- Manager: React, TypeScript, Tailwind CSS e TanStack Query, organizado por features e com Design System próprio.
- Uma instância independente por cliente e ambiente, sem introduzir um runtime multi-tenant.
- Contratos HTTP versionados e builds independentes para Backend e Manager.

### Classificação

| Prioridade | Significado |
|---|---|
| P2 — Média | Melhoria relevante para segurança, manutenção, escalabilidade ou confiabilidade. Deve ser planejada de acordo com o crescimento do projeto. |
| P3 — Baixa | Melhoria incremental, de conveniência ou otimização. Implementar quando houver benefício concreto e sem antecipar complexidade. |

## 2. Backlog de prioridade média (P2)

### P2.01 — Compatibilidade de contratos Backend/Manager

**Status:** Pendente  
**Área:** Full stack / contratos de API

**Contexto:** O Backend utiliza Zod e gera OpenAPI. O Manager mantém seus próprios tipos e validadores de resposta. Essa separação permite builds independentes, mas cria risco de divergência à medida que novas APIs são adicionadas.

**Melhoria proposta:**

- Utilizar o OpenAPI existente como referência para verificar a compatibilidade entre os consumidores e a API.
- Avaliar geração de tipos ou de um cliente tipado a partir do contrato, somente quando o ganho justificar o custo de manutenção.
- Automatizar verificações de alterações incompatíveis e manter validação de respostas em runtime.
- Preservar a infraestrutura atual de timeout, cancelamento, erros e autenticação; não importar diretamente módulos internos do Backend no Manager.
- Não substituir desnecessariamente decoders que também validam regras semânticas do cliente, como a validade temporal da sessão.

**Critérios de aceitação:** alterações incompatíveis são detectadas na validação; contratos permanecem versionados; ambos os projetos continuam compilando e sendo testados de forma independente.

**Momento sugerido:** durante a expansão das APIs de Produtos e Categorias, antes de proliferarem contratos duplicados.

### P2.02 — Cobertura de testes do Manager no CI

**Status:** Pendente  
**Área:** Manager / testabilidade

**Contexto:** O Manager possui testes unitários, de componentes e Playwright. A revisão anterior não identificou um quality gate de cobertura equivalente ao existente no Backend.

**Melhoria proposta:**

- Configurar cobertura com Vitest e um provider compatível com a versão instalada.
- Medir a cobertura inicial de statements, branches, functions e lines.
- Definir limites realistas com base nessa medição e nos módulos críticos, especialmente sessão, operações privadas, HTTP Client e configuração.
- Integrar a verificação ao GitHub Actions e disponibilizar relatórios sem dados sensíveis.
- Aumentar os limites gradualmente; evitar testes artificiais feitos apenas para atingir percentuais.

**Critérios de aceitação:** o CI mede cobertura, falha quando os limites acordados não são atingidos e mantém todos os quality gates existentes. Não reduzir a cobertura exigida do Backend.

**Momento sugerido:** antes de acumular várias features no Manager.

### P2.03 — Segurança de dependências e cadeia de suprimentos

**Status:** Pendente de verificação e implementação complementar  
**Área:** Full stack / CI / segurança

**Melhoria proposta:**

- Verificar os mecanismos de segurança já habilitados no GitHub antes de adicionar outros.
- Automatizar auditorias de dependências diretas e transitivas dos dois projetos, incluindo dependências de desenvolvimento relevantes.
- Avaliar Dependabot ou alternativa equivalente para alertas e atualizações de segurança.
- Habilitar secret scanning e proteção contra push de secrets, quando disponíveis para o repositório.
- Preservar lockfiles e instalações reproduzíveis; avaliar pinagem de GitHub Actions por SHA e atualização controlada.
- Definir política de triagem de vulnerabilidades considerando gravidade, exposição, explorabilidade e disponibilidade de correção.
- Não atualizar versões principais automaticamente nem fazer merge sem as validações existentes.

**Critérios de aceitação:** vulnerabilidades e possíveis secrets são detectados por mecanismos verificáveis; achados possuem procedimento de triagem; atualizações preservam a estabilidade do projeto.

**Momento sugerido:** durante a preparação operacional para staging e antes da produção. Vulnerabilidades críticas confirmadas devem receber prioridade própria, independentemente deste backlog.

### P2.04 — Autorização extensível por funcionalidade e operação

**Status:** Pendente  
**Área:** Backend / Manager / segurança

**Contexto:** O sistema possui os roles `owner`, `admin` e `user`. Owner e admin têm permissões equivalentes nesta etapa. Novos módulos exigirão regras específicas de acesso e escrita.

**Melhoria proposta:**

- Definir permissões de leitura, criação, edição, exclusão e ações sensíveis conforme os requisitos de cada feature.
- Manter as decisões de autorização no Backend, com políticas de domínio e testes de permissões.
- Revalidar condições críticas dentro das escritas quando alterações concorrentes puderem tornar uma autorização anterior obsoleta.
- Utilizar as permissões no Manager para adequar a interface, sem tratá-las como barreira de segurança.
- Preservar as diferenças entre autenticação (401) e autorização (403).
- Evitar construir antecipadamente um sistema complexo de RBAC/ABAC, tabelas dinâmicas de permissões ou um motor genérico de regras.

**Critérios de aceitação:** ações não autorizadas são rejeitadas pelo Backend, inclusive quando chamadas diretamente; testes cobrem roles, mudanças de permissão e operações sensíveis; as permissões atuais não são alteradas sem aprovação.

**Momento sugerido:** junto com a implementação de cada funcionalidade protegida, começando por Produtos e Categorias.

### P2.05 — Simplificação progressiva da coordenação de autenticação

**Status:** Parcialmente atendida pela Phase 04.1; reavaliar antes de refatorar  
**Área:** Manager / manutenibilidade

**Contexto:** A Phase 04.1 já separou parte da lógica em `sessionLifecycle.ts`, `sessionSync.ts` e `privateOperations.ts`. A proposta original de extrair lógica do hook `useSession.ts` foi, portanto, parcialmente contemplada.

**Melhoria proposta:**

- Revisar a complexidade restante em `useSession.ts` quando novas necessidades de autenticação surgirem.
- Extrair regras puras ou coordenação adicional somente se houver ganho claro de testabilidade e compreensão.
- Preservar o TanStack Query como fonte de identidade no cliente e o Backend como autoridade final.
- Preservar handoff, expiração absoluta, cancelamento, isolamento por geração, concorrência e sincronização entre abas.
- Evitar duplicação de estado e introdução de uma máquina de estados ou biblioteca adicional sem necessidade comprovada.

**Critérios de aceitação:** eventual refatoração reduz complexidade sem alterar contratos ou comportamento; testes de login, logout, expiração, concorrência e sincronização continuam passando.

**Momento sugerido:** quando houver uma mudança concreta na autenticação ou evidência de dificuldade de manutenção. Não refatorar apenas para concluir este item.

### P2.06 — Padrões de escalabilidade do banco de dados

**Status:** Pendente  
**Área:** Backend / Cloudflare D1

**Melhoria proposta:**

- Definir convenções para paginação, ordenação determinística, filtros e limites de tamanho de página.
- Escolher paginação por offset ou cursor de acordo com o volume e a natureza do recurso.
- Criar índices com base nas consultas reais e revisar planos de execução quando necessário.
- Definir padrões de integridade referencial, migrations incrementais, auditoria e operações concorrentes.
- Avaliar idempotência para operações que não podem ser duplicadas, como criação de pedidos e movimentações de pagamentos.
- Evitar consultas N+1, leituras ilimitadas e carregamento desnecessário de dados.
- Considerar limites e custos do D1/Workers com medições reais; manter isolamento por instalação.

**Critérios de aceitação:** listagens são limitadas e previsíveis; consultas importantes possuem índices justificados; invariantes e cenários concorrentes são testados; migrations preservam dados existentes.

**Momento sugerido:** implementar incrementalmente com os primeiros módulos de negócio, especialmente antes de Pedidos, Pagamentos e relatórios.

### P2.07 — Fortalecer limites arquiteturais automatizados

**Status:** Pendente  
**Área:** Full stack / arquitetura

**Contexto:** As regras atuais de ESLint já protegem parte das fronteiras arquiteturais. Conforme surgirem novos módulos e features, aumenta a possibilidade de imports internos indevidos e dependências circulares.

**Melhoria proposta:**

- Reforçar o uso dos entry points públicos de módulos e features.
- Impedir imports diretos dos detalhes internos de outra feature ou módulo, respeitando as dependências explicitamente permitidas.
- Avaliar detecção automatizada de ciclos, inclusive entre barrels.
- Preservar a independência de Domain/Application em relação a HTTP e infraestrutura, bem como do Design System em relação a lógica de negócio.
- Manter o lint compreensível; introduzir ferramentas adicionais apenas quando as regras existentes forem insuficientes.

**Critérios de aceitação:** violações representativas são detectadas no CI; dependências legítimas continuam possíveis; não há necessidade de ignorar regras para implementar features normais.

**Momento sugerido:** quando os primeiros módulos adicionais estiverem implementados, antes que dependências cruzadas se disseminem.

### P2.08 — Garantir adoção dos helpers de operações privadas

**Status:** Infraestrutura implementada; adoção nas futuras features pendente  
**Área:** Manager / segurança

**Contexto:** A Phase 04.1 introduziu `privateQuery` e `runPrivateMutation`. As proteções de invalidação de sessão e isolamento de geração dependem de seu uso nas operações privadas.

**Melhoria proposta:**

- Usar os helpers existentes em todas as novas queries e mutations autenticadas, ou um mecanismo equivalente explicitamente revisado.
- Definir chaves por recurso, filtros e identificadores, preservando a geração da sessão.
- Revalidar o ciclo de vida antes de atualizar cache e descartar resultados pertencentes a sessões anteriores.
- Manter escritas de cache em callbacks síncronos protegidos e nunca repetir automaticamente operações de resultado incerto.
- Documentar a convenção nos guias existentes e revisar se testes ou regras arquiteturais simples podem detectar bypasses involuntários.

**Critérios de aceitação:** as primeiras features privadas demonstram o padrão; testes cobrem logout ou mudança de identidade durante operações pendentes, respostas atrasadas e denials obsoletos.

**Momento sugerido:** desde a primeira funcionalidade de negócio protegida. Não criar features fictícias apenas para demonstrar o padrão.

## 3. Backlog de prioridade baixa (P3)

### P3.01 — Performance do bundle e carregamento por feature

**Status:** Pendente, sem urgência identificada  
**Área:** Manager / performance

**Contexto:** O build da Phase 04 anterior ao hardening produziu aproximadamente 105 KB de JavaScript comprimido com gzip. Essa é uma referência histórica, não uma medição do bundle atual.

**Melhoria proposta:**

- Medir tamanho do bundle, carregamento inicial e desempenho em dispositivos representativos.
- Avaliar lazy loading por rota/feature à medida que o Manager crescer.
- Evitar carregar antecipadamente relatórios, bibliotecas pesadas e funcionalidades não utilizadas.
- Preservar estados de carregamento, tratamento de erros e acessibilidade durante navegação.

**Critérios de aceitação:** otimizações são justificadas por medições e não geram regressões de navegação, experiência ou estabilidade.

**Momento sugerido:** quando novas features aumentarem significativamente o bundle ou houver evidência de lentidão.

### P3.02 — Padronização das versões do Node.js

**Status:** Pendente de avaliação  
**Área:** Full stack / tooling / CI

**Contexto:** Os projetos utilizam versões distintas do Node.js em parte de seus ambientes e workflows. O staging já utiliza a versão configurada pelo Manager para validar ambos os builds.

**Melhoria proposta:**

- Revisar a matriz de compatibilidade de Wrangler, Vite, Vitest, Better Auth e demais ferramentas.
- Avaliar uma versão comum suportada, preferencialmente LTS quando compatível com o projeto.
- Alinhar configurações de desenvolvimento, `engines`, CI e documentação quando fizer sentido.
- Preservar a independência dos lockfiles e a compatibilidade do runtime Cloudflare Workers.

**Critérios de aceitação:** ambientes suportados são documentados e reproduzíveis; builds, testes e dry-runs passam com a versão escolhida. Se versões diferentes forem necessárias, documentar a justificativa.

**Momento sugerido:** durante uma atualização planejada de tooling.

### P3.03 — Internacionalização incremental

**Status:** Pendente, dependente de necessidade de produto  
**Área:** Manager / experiência de usuário

**Contexto:** A interface atual é em espanhol e já centraliza parte dos textos por feature.

**Melhoria proposta:**

- Continuar separando textos de interface e mensagens de erro da lógica de apresentação.
- Centralizar formatação de datas, números, moedas e outros valores quando houver repetição real.
- Adotar uma biblioteca de i18n somente quando houver requisito de múltiplos idiomas ou complexidade que justifique a dependência.
- Preservar espanhol como idioma atual e não alterar textos ou regras regionais sem aprovação.

**Critérios de aceitação:** textos permanecem organizados e consistentes; eventual suporte a novos idiomas possui fallback e testes de formatação.

**Momento sugerido:** quando uma nova instalação exigir outro idioma ou quando a repetição de formatação se tornar relevante.

### P3.04 — Corrigir nome do documento de integração adiada

**Status:** Pendente  
**Área:** Documentação

Renomear `specifications/peding-automated-integration-tests.md` para `specifications/pending-automated-integration-tests.md` e atualizar todas as referências existentes no repositório.

**Critérios de aceitação:** não permanecem links ou referências apontando para o nome anterior; conteúdo e status da especificação são preservados.

**Momento sugerido:** próxima manutenção de documentação.

## 4. Riscos de segurança de prioridade média que dependem de decisão de produto

Os itens abaixo são propostas de evolução de políticas, não correções de defeitos confirmados. Não devem alterar automaticamente os requisitos de autenticação aprovados.

| ID | Proposta | Risco atual | Direção sugerida |
|---|---|---|---|
| P2.S01 | Evoluir o rate limiting | Limitação por IP pode sofrer com tentativas distribuídas, rajadas entre janelas e redes compartilhadas. | Medir tráfego em staging, avaliar proteções no edge e estratégias graduais sem prejudicar usuários legítimos. |
| P2.S02 | Revisar exposição de sessões | Uma sessão de sete dias pode permanecer utilizável até expiração ou revogação caso a credencial de sessão seja comprometida. | Avaliar reautenticação para operações sensíveis, revogação e controles adicionais; manter o prazo atual até aprovação de mudanças. |
| P2.S03 | MFA / 2FA | Contas administrativas não possuem um segundo fator de autenticação. | Avaliar fatores suportados, enrollment, recuperação, revogação e migração de contas antes de implementar. |

**Critério geral:** apresentar trade-offs, impacto sobre usuários, estratégia de migração e testes antes de solicitar aprovação. A classificação deve ser revista antes de produção conforme a exposição real do sistema.

## 5. Ordem sugerida de execução

Esta sequência é uma recomendação de planejamento, não um novo cronograma aprovado.

| Momento | Itens recomendados |
|---|---|
| Preparação operacional e staging | P2.03; avaliar P2.02 e P3.02. |
| Primeiras funcionalidades (Produtos e Categorias) | P2.01, P2.04, P2.06 e P2.08, de forma incremental. |
| Crescimento dos módulos | P2.07; concluir P2.02 caso ainda esteja pendente; reavaliar P2.05. |
| Antes da produção | Reavaliar P2.S01, P2.S02 e P2.S03, além das pendências de alta prioridade já registradas. |
| Conforme necessidade real | P3.01, P3.02, P3.03 e P3.04. |

## 6. Pendências de alta prioridade mantidas fora deste backlog

Para evitar confundir melhorias opcionais com requisitos de liberação, os seguintes itens não são reclassificados neste documento:

- **P1.5 — Testes automatizados reais Backend + Manager:** adiados por decisão do projeto. Ver [especificação existente](https://github.com/tatsunorijp/orient-system/blob/88fa78f2575eca4fb41ce7fc3905da1e0698f15d/specifications/peding-automated-integration-tests.md).
- **Validação remota de staging:** provisionamento, Cloudflare Access, smoke tests reais por HTTPS, cookies, CORS, migrations e isolamento de instalações. Ver [documentação de staging](https://github.com/tatsunorijp/orient-system/blob/88fa78f2575eca4fb41ce7fc3905da1e0698f15d/orient-system-be/documents/staging.md).
- **Políticas de senha e bloqueio de conta:** reconsiderar o mínimo de seis caracteres e o risco de bloqueio intencional do owner antes da produção, mediante aprovação explícita.

## 7. Orientações para implementação futura (Codex)

Ao retomar qualquer item deste backlog:

1. Ler o `AGENTS.md` raiz e os arquivos de instruções relevantes ao escopo da tarefa.
2. Revisar o código e a documentação atuais; confirmar se a melhoria ainda é necessária ou já foi atendida por outra feature.
3. Implementar somente o escopo selecionado, preservando decisões de arquitetura, regras de negócio e segurança previamente aprovadas.
4. Aplicar SOLID, DRY, KISS e YAGNI de forma pragmática. Evitar abstrações especulativas, novas dependências sem justificativa e refatorações sem benefício verificável.
5. Adicionar testes proporcionais ao risco e executar os quality gates aplicáveis sem reduzir thresholds ou desabilitar proteções.
6. Atualizar os documentos existentes e manter os `AGENTS.md` concisos, com referências para informações detalhadas.
7. Registrar resultados reais, limitações, decisões e pendências. Atualizar o status deste backlog após a validação.
8. Não executar commit, push, merge, provisionamento remoto ou deployment automaticamente sem autorização explícita para a tarefa.

### Referências técnicas

- [Repositório Orient System](https://github.com/tatsunorijp/orient-system)
- [Arquitetura do Manager](https://github.com/tatsunorijp/orient-system/blob/88fa78f2575eca4fb41ce7fc3905da1e0698f15d/orient-system-management/documents/architecture.md)
- [Gerenciamento de estado e operações privadas](https://github.com/tatsunorijp/orient-system/blob/88fa78f2575eca4fb41ce7fc3905da1e0698f15d/orient-system-management/documents/state-management.md)
- [Decisões e riscos de segurança de sessão](https://github.com/tatsunorijp/orient-system/blob/88fa78f2575eca4fb41ce7fc3905da1e0698f15d/orient-system-be/documents/003-session-delivery.md)
- [CI Manager](https://github.com/tatsunorijp/orient-system/actions/runs/51854648182), [CI Backend](https://github.com/tatsunorijp/orient-system/actions/runs/51854648146) e [CI Staging](https://github.com/tatsunorijp/orient-system/actions/runs/51854648212)

---

Este documento consolida as recomendações das revisões anteriores. Não representa uma nova auditoria nem confirma o estado do repositório após o commit de referência. O objetivo é manter as melhorias rastreáveis e permitir que o desenvolvimento das funcionalidades avance sem um ciclo interminável de refatorações preventivas.
