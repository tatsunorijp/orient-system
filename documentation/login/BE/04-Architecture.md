# 04 — Arquitetura e segurança

**Versão:** 0.3 · Backend inicial · 23/12/2026

## Decisões recuperadas da documentação geral

| Área | Escolha |
|---|---|
| Linguagem | TypeScript strict |
| Backend | Hono sobre Cloudflare Workers |
| Auth | Better Auth |
| Banco | Cloudflare D1 dedicado por instalação/ambiente |
| ORM/migrations | Drizzle ORM + Drizzle Kit; aplicar migrations com Wrangler |
| Contratos | Zod + OpenAPI 3.1 para endpoints próprios |
| Workspace | pnpm + Workspaces |
| Testes | Vitest, ambiente Workers/D1; Playwright quando houver Manager |
| Qualidade/deploy | ESLint, Prettier, tsc, Wrangler e GitHub Actions |

Stack proposta em Architecture.md v0.4, ainda sem versões pinadas ou compatibilidade executada. A arquitetura permanece monólito modular, código compartilhado e recursos dedicados por cliente. Sem microserviços, tenantId, integração de e-mail ou IA. Manager React/Vite é integração posterior; sua UI usará componentes próprios conforme decisões do projeto, não é objeto desta entrega.

## Organização

Preservar estrutura geral do workspace, adaptando o módulo `access` para ser o primeiro implementado. Pastas abaixo são proposta de organização interna, não árvore existente:

```text
apps/
  api/
    src/
      modules/
        access/
          presentation/     # rotas, DTOs, validação e mapeamento HTTP
          application/      # consulta/edição, provisionamento, reset, políticas
          domain/           # User, UserRole, regras e ports necessários
          infrastructure/   # adapter Better Auth e repositórios
      shared/               # errors, middleware, clock, ids
packages/
  contracts/                # schemas Zod, DTOs, enums e OpenAPI
  database/                 # Drizzle schema, migrations e adapters
  config/                   # tooling compartilhado
infrastructure/
  cloudflare/               # configuração Wrangler por instância
  scripts/                  # provisionamento e operações administrativas
  instances/                # manifestos não sensíveis
tests/                     # integração e contrato
```

Não criar abstrações sem uso. Composition root injeta dependências; domínio/application não dependem de Hono, Drizzle ou runtime Cloudflare diretamente. Better Auth controla credenciais e sessões, adapter resolve identidade para perfil de domínio. `ActorContext` validado no servidor e interface `AuthorizationPolicy` centralizam acesso. Não confiar em role/actor enviado pelo cliente.

## Fluxo

```mermaid
flowchart TD
    M[Manager] --> W[Hono API Worker]
    W --> A[Better Auth adapter]
    A --> D[(D1 da instalação)]
    W --> G[Guard de sessão]
    G --> A
    G --> U[Perfil ativo e ActorContext]
    U --> D
    U --> P[AuthorizationPolicy]
    P --> R[Use case protegido]
    R --> D
```

Topologia proposta nos documentos gerais: site `orientfood.com.py`, Manager `admin.orientfood.com.py`, API `api.orientfood.com.py`, domínios ilustrativos. Cookies da API host-only, sem compartilhamento entre clientes; Manager envia credenciais na requisição cross-origin e CORS permite exclusivamente origens configuradas. Validar domínios reais, HTTPS e comportamento no navegador. Não usar wildcard com credenciais.

## Sessões e Better Auth

Configuração pretendida conforme Architecture.md §4.1: `expiresIn: 604800`, `disableSessionRefresh: true`, sem cookie cache que atrase revogação (nomes e efeito a confirmar na versão pinada). O relógio do servidor é a fonte de verdade. Cada login bem-sucedido cria nova sessão; não remover sessões anteriores. Não configurar refresh, rotação automática que estenda prazo, armazenamento em localStorage ou token Bearer adicional para o Manager neste incremento.

Validação de rota própria: validar credencial e expiração no servidor → carregar perfil atual e verificar ativo → criar ActorContext → autorização de ação/alvo → caso de uso. Não permitir que o cache bypass revogação. Conta inativa/sem perfil não pode criar sessão utilizável. Atualizar lastLoginAt somente após login bem-sucedido. Owner/Admin compartilham a mesma política; a única diferença futura é ativação/desativação de funcionalidades exclusiva de Owner. Guard deve negar por padrão, inclusive em falha de dependência; não tratar erro de banco como sessão expirada.

### Classificação de expiração

Prova de conceito obrigatória: verificar se a versão/adapter Better Auth permite distinguir sessão expirada de sessão ausente/inválida antes da remoção automática de registros. Usar resultado suportado pela biblioteca quando disponível. Caso não exista distinção, avaliar lookup interno somente de credencial previamente validada conforme formato/assinatura Better Auth, antes de limpeza, ou metadado mínimo de expiração retido por tempo limitado, sem armazenar uma segunda credencial utilizável. Não confiar em token, timestamp ou alegação de expiração fornecidos pelo cliente sem validação; não fazer fallback de autenticação em registro expirado/revogado.

A retenção/limpeza deve impedir crescimento indefinido e respeitar privacidade; prazo e estratégia são pendentes. Não exigir conservar tokens brutos expirados além do necessário pela biblioteca. Se cookie expirado foi removido pelo navegador ou registro já não é reconhecível, retornar 401 `UNAUTHENTICATED`, conforme contrato. Testar `SESSION_EXPIRED` para token reconhecido ainda apresentado. Não estender sessão para classificar erro. Se nenhuma estratégia suportada conseguir essa distinção, registrar bloqueio técnico e revisar contrato antes de declarar aceite, sem inventar capacidade do framework.

## Scripts administrativos obrigatórios

Entregar dois scripts reutilizáveis em `infrastructure/scripts/`, com documentação de execução local e remota autorizada. Nomes/comandos abaixo são propostas (não implementados):

```bash
pnpm user:create --instance orient-food --env local
pnpm user:reset-password --instance orient-food --env local
```

O primeiro coleta nome, e-mail, role (`owner`, `admin`, `user`) e senha protegida; cria identidade Better Auth e perfil de domínio vinculado, UUID automático, isActive=true, contador zero e lockedAt=null. O Owner inicial usa os valores do arquivo 02. Se o e-mail já existir, falhar sem duplicar ou sobrescrever dados. Não usar credenciais reais nas fixtures.

O segundo coleta e-mail e nova senha por entrada protegida; exige identificação/verificação do titular pelo operador fora do sistema. Deve funcionar mesmo quando todos os administradores estiverem bloqueados, sem depender de sessão do Manager. Validar senha mínima de seis caracteres, atualizar credencial por mecanismo suportado pelo Better Auth, revogar todas as sessões, zerar contador e remover bloqueio; se bloqueada por tentativas, restaurar isActive=true. Conta desativada administrativamente permanece desativada até reativação administrativa. Registrar auditoria sanitizada e só reportar sucesso após garantir todas as invariantes. Não recuperar senha antiga, não editar hashes por SQL improvisado, não criar reset público.

Ambos exigem operador com acesso de infraestrutura restrito, seleção explícita de instância/ambiente, confirmação do binding D1 e confirmação adicional para produção. Senha via prompt sem eco ou secret seguro, jamais em argumentos de shell, logs ou Git. Validar modo de execução com D1 remoto (não presumir acesso direto de Node ao binding Worker). Se for necessário um mecanismo server-side protegido para a operação, ele não deve ser roteável publicamente nem reutilizável pelo Manager. Não adicionar serviço de e-mail. O fluxo de entrega segura da nova credencial e eventual credencial temporária/troca obrigatória devem ser validados antes de produção, sem ampliar o MVP automaticamente.

## Política de senha e bloqueio

Configurar mínimo de 6 caracteres no Better Auth e nos scripts (interpretação de “dígitos” como comprimento, não somente números); nenhuma exigência adicional de composição. Confirmar opção de configuração, limite máximo técnico e compatibilidade na versão pinada. Não permitir que rotas nativas de alteração de senha burlem a regra. Senhas tão curtas têm risco elevado; não são uma recomendação para produção.

O módulo access deve controlar persistentemente falhas consecutivas por identidade, usando `failedLoginAttempts` e `lockedAt` (representação proposta), junto a `isActive`. Validar integração/hook Better Auth para contar exclusivamente falhas reais de senha sem enumerar contas ou criar sessões utilizáveis antes de confirmar perfil ativo. Operações concorrentes precisam ser serializáveis no efeito por conta: incremento sem perda, bloqueio na décima falha, nenhuma sessão utilizável após bloqueio, reset ou desativação, inclusive login em andamento. Login válido só zera contador se a conta ainda estiver ativa; reset concorrente não pode permitir credencial anterior ou reaplicar falhas de uma credencial já substituída. Evitar pré-check isolado seguido de escrita sem proteção.

Rate limiting por origem e proteção contra automação complementam o contador global por conta; definir parâmetros operacionais após testes sem substituir o limite de 10. Bloquear após falhas pode permitir negação de serviço direcionada; registrar alertas/auditoria e manter recuperação protegida. Não criar auto-unlock por tempo, nem endpoint de desbloqueio independente da redefinição.

## Consistência em D1 e último Owner

Bloqueio, desativação e reset devem invalidar sessões e impedir novas sessões utilizáveis durante mutações. Em falha parcial, falhar fechado, não informar sucesso e prever reconciliação. D1 não oferece transação interativa tradicional; `batch()` é atômico para statements suportados, mas UPDATE com zero linhas não é erro automático (Architecture.md §4.2). Validar estratégia em testes reais Workers/D1; não presumir atomicidade de múltiplas chamadas da biblioteca.

Preservar proteção contra remoção administrativa voluntária do último Owner ativo, por desativação ou mudança de role, com mesma regra para Owner e Admin. Bloqueio automático deve alcançar também o último Owner; pode não haver Owner ativo até recuperação protegida. Não usar essa proteção para ignorar a décima falha. Mudança de role deve ser lida da fonte atual em toda autorização.

## Segurança mínima

- HTTPS, secrets Better Auth independentes por ambiente/instância, bindings D1 isolados, nunca dados reais em teste ou secrets no Git.
- Hashing e token delegados à biblioteca; nenhum password, token, cookie ou hash em logs/respostas de perfil.
- Cookies HttpOnly, Secure, SameSite=Lax host-only; CORS allow-list, Origin/CSRF, rate limit e validação de entrada. Mínimo de 6 caracteres e bloqueio após 10 falhas consecutivas por conta; limites adicionais por origem pendentes.
- Desabilitar cadastro público e rotas nativas não autorizadas, incluindo caminhos que contornem edição de usuário, reset ou verificação de conta ativa.
- Autorização no backend; prevenir mass assignment, escalada e IDOR. Não permitir retirada administrativa voluntária do último Owner ativo; bloqueio automático é exceção com recuperação via script.
- Logs estruturados com requestId, ação, status e contexto mínimo; auditoria crítica de edição/desativação/reset sem segredos. Modelo geral AuditLog permanece referência; mecanismo mínimo desta etapa a definir, sem exigir módulo completo de consulta.
- Sem cache público de dados administrativos; impedir cache de sessão que atrase revogação. Adaptador de ator de teste apenas em ambiente não produtivo; negar em produção.
- Não implantar manager/API administrativa publicamente antes de passar os testes de autenticação e segurança.

## Ordem de implementação proposta

1. Configurar workspace, Hono Worker, D1/Drizzle e testes. Pinar Better Auth e verificar compatibilidade real, schema, migrations, sessão fixa, classificação de expiração e revogação.
2. Criar schema de identidade/perfil e script de criação reutilizável e provisionamento manual do Owner; fixtures fictícias para ambientes de teste.
3. Montar Better Auth e implementar login, guard, consulta de sessão e logout; proteger uma rota de teste.
4. Implementar edição de perfil/usuários (incluindo role), autorização igual de Owner/Admin, contador e bloqueio na décima falha, desativação e script de reset; testar concorrência e recuperação do último Owner bloqueado.
5. Executar testes de contrato, segurança e isolamento com duas instâncias; registrar decisões técnicas. Somente depois integrar o Manager.

## Referências

Architecture.md geral §§2–5, 8–9 e 11; Models.md §7; API.md §§1.2 e 3. Referências técnicas herdadas: [Better Auth sessions](https://better-auth.com/docs/concepts/session-management), [Options](https://better-auth.com/docs/reference/options), [Email & Password](https://better-auth.com/docs/authentication/email-password), [Cloudflare D1 API](https://developers.cloudflare.com/d1/worker-api/d1-database/), [Drizzle D1](https://orm.drizzle.team/docs/sqlite/connect-cloudflare-d1). Links para validação posterior; nenhuma versão foi testada nesta revisão.
