# Restaurant Management System — Architecture

**Versão:** 0.4 · Arquitetura proposta · [Product](Product.md) · [Models](Models.md) · [API](API.md)

## 1. Decisões fundamentais

Single-tenant, uma instância por cliente, uma base de código de gestão compartilhada e um repositório de site por cliente (dois no piloto), domínio próprio, recursos Cloudflare dedicados. Backend como monólito modular (não microserviços). REST versionado. Banco relacional por instância. Sites com design e código próprios; gestão comum sem forks. Sem dependências WhatsApp API/IA, ProductVariant ou entidade Payment no MVP. Entrega incremental, com acesso completo em etapa posterior e proteção obrigatória de qualquer ambiente remoto administrativo. Integrações futuras devem reutilizar casos de uso, não acessar tabelas diretamente.

![Arquitetura Cloudflare de uma instância](assets/cloudflare.svg)

## 2. Stack proposta

| Área | Ferramenta | Motivo |
|---|---|---|
| Linguagem | TypeScript (strict) | Tipos, async/await, ecossistema Workers, mesma linguagem para web/backend |
| Site público | Independente por cliente | Integração visual e escolha de stack adiadas |
| Manager | React + Vite | SPA responsiva e componentes reutilizáveis |
| UI Manager | Tailwind CSS + shadcn/ui | Componentes acessíveis e personalização |
| Navegação | React Router | Rotas administrativas protegidas no cliente |
| Estado remoto | TanStack Query | Cache, invalidação, polling e estados de erro |
| Backend | Hono sobre Workers | Runtime Web Standards, rotas e middleware |
| Validação/contratos | Zod + OpenAPI 3.1 (Hono Zod OpenAPI ou equivalente) | Validação em runtime e contrato versionado |
| Persistência | Drizzle ORM + Drizzle Kit | Schema tipado, geração de migrations SQL D1 |
| Banco | Cloudflare D1 | SQLite relacional, binding independente |
| Mídia | Cloudflare R2 | Bucket independente por instância |
| Build/dependências | pnpm + Workspaces no repo de gestão | Lockfile, projetos internos, ferramentas compartilhadas |
| Deploy | Wrangler + Cloudflare API + GitHub Actions | Provisionamento e CI/CD reproduzíveis |
| Testes | Vitest, ambiente de teste Workers e Playwright | Unitários, integração realista e E2E |
| Qualidade | ESLint, Prettier, tsc | Consistência, análise estática |
| Autenticação | Better Auth (fase posterior) | E-mail/senha, sessão revogável, compatibilidade D1 a testar |

Python é alternativa viável, mas não precisamos dele para consumir IA por API no futuro. TypeScript é a escolha proposta, ainda não versão de dependência congelada. Validar compatibilidade de bibliotecas com Workers (não presumir Node completo). Não instalar frameworks/serviços de IA ou Meta nesta fase.

## 3. Dois repositórios e fronteiras

![Organização dos dois repositórios](assets/repositories.svg)

### 3.1. Site público — `OrientFoodSPA` (existente)

O design, identidade, logo, capa, layout, textos, redes sociais e SEO de cada cliente serão desenvolvidos sob medida no repositório do seu site. Sem template visual obrigatório, editor de páginas, design tokens configuráveis por backend ou WebsiteSettings. Não alterar o site existente nesta etapa. Para outros clientes, criar sites independentes; a decisão de stack e organização interna fica a cargo de cada projeto. Os dois repositórios do piloto são o site atual e a gestão compartilhada; não há obrigação de manter exatamente dois repositórios globalmente quando surgirem outros clientes.

O site consome apenas endpoints públicos documentados, com base URL da API configurada por deploy. Produtos, preços, disponibilidade e horários são dados dinâmicos possíveis. Não acessar schema diretamente, não incluir secrets de admin ou consultar endpoints privados. OpenAPI versionado e testes de consumidor quando a integração ocorrer. O link WhatsApp existente permanece sem integração Meta.

### 3.2. Gestão, backend e database — `restaurant-management-system` (proposto)

```text
restaurant-management-system/
├── apps/
│   ├── manager/             # React SPA
│   └── api/                 # Hono Worker, composition root
│       └── src/
│           ├── modules/
│           │   ├── access/
│           │   ├── restaurant/
│           │   ├── catalog/
│           │   ├── hours/
│           │   ├── customers/
│           │   ├── orders/
│           │   ├── payments/      # casos de uso no Order, sem tabela própria
│           │   ├── reporting/
│           │   └── audit/
│           └── shared/      # errors, middleware, clock, ids
├── packages/
│   ├── contracts/           # schemas Zod, DTOs, enums, OpenAPI
│   ├── database/            # Drizzle schema, migrations, adapters
│   └── config/              # tooling comum
├── infrastructure/
│   ├── cloudflare/          # templates Wrangler
│   ├── scripts/             # provision, migrate, deploy, backup
│   └── instances/           # manifestos privados não sensíveis
├── docs/                    # estes cinco arquivos + assets/
├── tests/                   # contract/integration/E2E
├── pnpm-workspace.yaml
└── .github/workflows/
```

Manager e API compartilham contracts (não entidades de persistência ou segredos). Publicar OpenAPI JSON versionado como artefato de release, usar versão pinada no site. Mudança de contrato: API compatível primeiro, site depois; testes de consumidor nos dois repositórios. Se necessário, publicar pacote de contratos privado depois, não criar repositório adicional de contratos agora. Não guardar dump de produção no Git.

## 4. Arquitetura interna do backend

![Fluxo de camadas](assets/backend-layers.svg)

Organizar por módulo, com separação pragmática de responsabilidades:

- Presentation/HTTP: Hono, validação Zod, DTOs, middleware, auth, mapeamento de erros.
- Application: use cases (CreateOrder, UpdateOrder, ReopenOrder, ChangeAvailability, RecordPayment), autorização de ação, coordenação da unidade de trabalho e ports.
- Domain: regras de pedido, preço, estado, horário, permissões, sem dependência de Hono/Drizzle/Cloudflare.
- Infrastructure: D1/Drizzle, R2, auth adapter, clock, UUID, log. Implementa interfaces usadas pelos casos de uso.

Dependências voltadas para o domínio; composition root injeta implementações através de factories simples. Não criar interfaces/classes para tudo: use abstrações onde isolam I/O ou facilitam testes. Módulos comunicam por casos de uso/ports; evitar acesso direto a tabelas de outro módulo sem contrato. Um backend Worker por cliente; não há servidor Node permanente. Domínio e application são testáveis com fakes e relógio injetado.

### 4.1. Acesso incremental: Better Auth + autorização

Desde a fundação, use cases recebem `ActorContext` validado pelo adaptador (actorId opcional, actorType, role/permissões quando disponíveis) e dependem de uma interface `AuthorizationPolicy`. Não receber role ou ator em payload. Regras de domínio, incluindo ações exclusivas em pedidos finalizados, reabertura e cadastro retroativo, ficam centralizadas; controllers não implementam regras duplicadas. Testar políticas com atores fictícios. O módulo completo access, telas de usuários, grants e flags entra posteriormente; não criar todos os fluxos antes do catálogo/pedidos.

Ambiente local pode injetar ator SYSTEM de teste; produção nunca pode ativar esse adaptador. Se piloto privado remoto precisar ser acessível antes do login próprio, proteger manager e API administrativa com Cloudflare Access ou perímetro equivalente, validar identidade no servidor e mapear operador confiável, limitar a equipe autorizada; não alegar granularidade ainda inexistente. Antes de disponibilizar acesso a funcionários fora desse perímetro, entregar autenticação, autorização e testes de segurança.

Better Auth escolhido para e-mail/senha, persistência das sessões e credenciais em D1 por instância. Configurar expiração de 604800 s (7 dias), proposta `disableSessionRefresh: true` para prazo fixo; novo login cria token independente com novo prazo, sem revogar automaticamente outros dispositivos. Logout atual revoga sessão no servidor; desativação/reset revogam todas. Cookie host-only HttpOnly/Secure/SameSite=Lax, CORS estrito, Origin/CSRF; sem token no localStorage; evitar cookie cache que permita sessão revogada. Sem cadastro público, MFA ou integração de e-mail inicialmente. Ativação/recuperação manual com verificação de identidade, credencial temporária ou token de uso único, expiração e auditoria. Validar fluxo de reset e revogação em D1, pois não há transação interativa tradicional. Não implementar hashing/sessões por conta própria.

Pipeline final: autenticação → usuário ativo/role/grants atuais → permissão/feature → regra de domínio → persistência e auditoria. Negar por padrão. Owner exclusivo para flags e grants; Admin não promove/administra pares; editCompleted/reopen/backdate são Admin/Owner e nunca grantable para User. Ver Functionalities.md. MFA posterior. E-mail transacional não é necessariamente pago: Resend Free anuncia 3.000 e-mails/mês, 100/dia, 3 domínios (consulta 22/12/2026); pode ser avaliado depois, não é dependência nem provedor escolhido. Referências ao final.

### 4.2. D1, concorrência e consistência

D1 não oferece transações interativas `BEGIN/COMMIT` através da binding. `batch()` executa statements em uma transação; um erro faz rollback. **Um UPDATE com zero linhas afetadas não é um erro automaticamente.** Logo não basta agrupar UPDATE condicional e INSERT de histórico: assegurar via SQL/constraints/triggers apropriados que falha de precondição aborta toda a mutação, ou usar statements que condicionem todos os efeitos e verifiquem resultado. Escolher padrão após prova de conceito. Nunca fazer read → check → write sem proteção concorrente.

Operações que exigem garantia atômica: contador de número de pedido, pedido + itens + histórico + idempotência, alteração com expectedVersion, reabertura, pagamento/reconciliação + atualização de versão, auditoria crítica, último Owner, substituição de horários/permissões. Implementar SQL parametrizado, índices e checks; provar concorrência em testes D1. Usar migrations geradas por Drizzle Kit e aplicadas via Wrangler D1 migrations (uma estratégia de execução, sem reaplicar via outra ferramenta).

Registrar valores versionados desde a criação e em cada alteração do total (`OrderTotalHistory`), além de auditoria de pagamento/reconciliação. Relatório inicial usa snapshots atuais agrupados por datas, não reconstrução histórica de caixa ou saldo na data de corte. Preservar paidAmount mesmo após editar total; mudanças financeiras excepcionais são auditadas. Para estoque futuro, capacidade e operações mais complexas, reavaliar D1, Durable Objects para coordenação ou PostgreSQL externo com Hyperdrive. Não introduzir essa complexidade agora. R2 e D1 não são uma única transação; tratar uploads com compensação e limpeza de órfãos.

## 5. Cloudflare e ambientes

| Recurso | MVP | Escopo |
|---|---|---|
| Workers Static Assets — storefront | Existente / integração posterior | Um Worker por instância |
| Workers Static Assets — manager | Sim | Um Worker por instância |
| Workers — API | Sim | Um Worker por instância |
| D1 | Sim | Banco dedicado |
| R2 | Sim | Bucket dedicado |
| DNS/Custom Domains/HTTPS | Sim | Zona/domínios próprios |
| Secrets | Sim | Por Worker/instância, nunca frontend |
| Observability | Sim | Logs estruturados e métricas por instância |
| Rate limiting/WAF | Sim, conforme plano | Proteger APIs, login e uploads |
| Cron | Se necessário | Limpeza/rotinas programadas |
| Queues / Durable Objects | Futuro | Jobs e tempo real após necessidade comprovada |

Exemplo ilustrativo: `orientfood.com.py`, `admin.orientfood.com.py`, `api.orientfood.com.py`. Cloudflare Custom Domains requer zona acessível à conta apropriada; confirmar DNS/transferência/registrador antes de provisionar. Autenticação e cookies entre subdomínios conforme API.md. Todos os bindings D1/R2 apontam para recursos daquela instância e ambiente. Desativar workers.dev públicos se não necessários. Impedir credenciais de administração Cloudflare dentro do backend de runtime.

Ambientes: local (Wrangler/isolados, sem banco produção), staging (recursos separados), production (por cliente). Criar duas instâncias fictícias já na fundação. CI usa credenciais de menor privilégio; nunca confiar apenas em prefixo de nome, verificar account ID, database ID, bucket e domínio esperados antes de alterações. Conta Cloudflare centralizada inicialmente é proposta; limites/faturamento/risco administrativo compartilhados exigem monitoramento. Domínio do cliente preferencialmente de propriedade do cliente. Custos dependem de planos, recursos e consumo; não fixados neste documento.

## 6. Provisionamento e configuração

![Provisionamento de instâncias](assets/provisioning.svg)

Manifesto não sensível no repositório privado de gestão, fonte de verdade de infraestrutura (não catálogo ou pedidos):

```json
{
  "instanceId": "orient-food",
  "environment": "production",
  "cloudflareAccountRef": "primary",
  "domains": {
    "storefront": "orientfood.com.py",
    "manager": "admin.orientfood.com.py",
    "api": "api.orientfood.com.py"
  },
  "resources": {
    "storefrontWorker": "orient-food-web",
    "managerWorker": "orient-food-manager",
    "apiWorker": "orient-food-api",
    "database": "orient-food-db",
    "bucket": "orient-food-storage"
  },
  "releases": { "storefront": "v1.0.0", "management": "v1.0.0" }
}
```

Identificadores reais dos recursos gerados e validados por automação; manter mapeamento protegido. `instanceId` é operacional, não campo nas tabelas de negócio. O repo de gestão coordena provisionamento e aciona pipeline do site com manifesto mínimo/artefato, usando autorização específica; evitar credencial ampla cross-repo. Manifestos e arquivos gerados não contêm tokens. Configurações do restaurante e, quando implementadas, flags ficam em D1; não são sobrescritas em deploy. Secrets por instância ficam em Cloudflare e CI secrets conforme uso.

Scripts próprios planejados (não comandos existentes):

```bash
pnpm instance:create --client orient-food --env staging
pnpm instance:migrate --client orient-food --env staging
pnpm instance:deploy --client orient-food --env staging
pnpm instance:status --client orient-food --env staging
pnpm instance:backup --client orient-food --env staging
```

Fluxo: validar manifesto e domínio → criar/reutilizar recursos idempotentemente → registrar bindings → aplicar migrations → seed padrão somente se ausente → configurar secrets e perímetro privado; provisionar Owner quando fase de acesso entregue → deploy API/manager e site → smoke tests → registrar versão/estado. Domínio/credenciais podem exigir intervenção humana. Evitar recriar recursos existentes. Modo dry-run e aprovação para produção. Terraform ou outro IaC declarativo pode ser avaliado depois; inicialmente Wrangler + scripts TS + Cloudflare API.

## 7. CI/CD, versões e recuperação

![Fluxo de releases](assets/releases.svg)

Pull request: lint, typecheck, unit, integração, build, contrato; branch protegida; artefatos imutáveis por release. Deploy staging, smoke/E2E, piloto Orient Food, rollout gradual por instância. Cada repo tem versão independente; manifesto registra par compatível. Usar mudanças aditivas e migrations expand/contract; aplicar por banco com registro de versão. Não executar migrations em runtime de requisição. Verificar capacidade/custo antes de rollout; erros de um cliente não devem interromper outros inadvertidamente. Pause rollout em falhas.

Rollback do Worker não reverte schema ou dados. Preferir correção forward em migrations destrutivas, backup antes de mudanças críticas e procedimento testado de restauração. D1 Time Travel conforme limites do plano; exportações periódicas para armazenamento de backup segregado, backup de R2 e manifestos, criptografia e controle de acesso. Definir RPO/RTO/retenção com cliente; não prometer disponibilidade ou retenção sem contrato. Testar restauração em ambiente isolado. Offboarding: exportar dados/arquivos conforme contrato, transferir domínio e revogar credenciais; exclusão com confirmação e retenção aplicável.

## 8. Segurança e observabilidade

- TLS, CORS estrito, CSRF, cookies seguros, rate limiting, validação Zod e SQL parametrizado. Password hashing/sessão delegados a solução confiável, MFA adiada. Limitar tentativas, sessões e uploads. Rejeitar campos extras.
- Acesso granular no servidor, menor privilégio, proteger último Owner e alvos administrativos. Não expor lista de funcionários, clientes ou pagamentos na API pública. Segredos e tokens em secrets; não em manifestos, banco de catálogo ou logs.
- R2 privado por padrão e mídia pública servida via API apenas quando publicada. Cache curto e invalidação/versionamento de imagens. Sem segredos em build SPA. CSP e proteção de conteúdo/URLs. Isolamento runtime e teste com duas instâncias.
- Logs estruturados (requestId, instanceId operacional, rota, status, duração, erro redigido), métricas de latência/erro/volume e custos; alertas para falha de deploy, DB, backups e disponibilidade. Auditoria de negócio separada de logs técnicos. Privacidade e política de retenção a definir antes de produção.

## 9. Estratégia de testes e critérios de aceite

| Tipo | Casos essenciais |
|---|---|
| Unitário | Totais, snapshot, state machine, pagamento/reconciliação, regras de edição/reabertura/retroativo, RBAC e flags quando entregues, horários e virada de dia |
| Integração (Workers/D1/R2) | Migrations, FKs, atomicidade, conflitos versionados, duplicações, upload e limpeza, último Owner concorrente (fase de acesso) |
| Contrato | Zod/OpenAPI, DTO público sem campos privados, códigos de erro, compatibilidade site/manager |
| Segurança | Matriz role × permissão × flag × alvo; IDOR, CSRF, CORS, escalada de privilégio, mass assignment |
| E2E | CRUD, pedidos ativos, edição após preparo, pagamento, divergência, reabertura e retroativo; fase de acesso: Owner habilita flag e User tenta ação proibida; site: quando integrado |
| Deploy/recuperação | Duas instâncias, bindings corretos, smoke, migrations, rollback e restore |

Não usar dados reais em staging; fixtures fictícias, relógio controlado. Testes concorrentes com mesma versão/idempotency key e operações de pagamento. Testar falha intermediária (histórico não deve persistir se mutação rejeitada). Testar feriados, horários noturnos e fuso. Responsividade, teclado e estados loading/empty/error.

## 10. Extensões futuras (sem implementação agora)

O módulo Orders não depende de WhatsApp/IA. Futuramente um adaptador de webhook autenticado chamará os mesmos casos de uso de criação/confirmação, usando idempotência, identidade de sistema e políticas de autonomia explícitas. Adicionar módulos e entidades de conversas, mensagens e configuração de IA quando especificados, sem usar IA como fonte da verdade de preço. Queues para processamento assíncrono, assinatura/deduplicação de eventos, handoff humano, limites de custo e retenção serão requisitos futuros. Uma aplicação Meta compartilhada pode exigir roteador de webhooks por número, mesmo mantendo backends single-tenant. Avaliar separadamente; não criar esse serviço hoje.

Control Plane futuro gerencia versões, clientes, recursos, custos e assinaturas, em banco próprio; não armazena pedidos nem faz parte do caminho crítico. Inicialmente scripts e manifestos bastam. Não introduzir fila, microserviços, event sourcing ou plataforma central antes de necessidade comprovada.

## 11. Roadmap e pendências técnicas

1. Fundação e catálogo/horários em ambiente privado; contratos, casos de uso, migrations, testes e interface de autorização desde o início.
2. Pedidos manuais, edição em todas as etapas ativas, reabertura/retroativo privilegiados, pagamentos simples, relatórios e auditoria. Validar concorrência D1 e regras financeiras de correção.
3. Better Auth, prova de compatibilidade Workers/D1, recuperação manual, usuários, RBAC e flags; teste de revogação, controle de acesso e último Owner. Gate de segurança antes de liberar manager administrativo na internet fora de perímetro privado.
4. Sites sob medida: análise OrientFoodSPA e integração somente quando priorizada; confirmar contratos e domínio, sem migração visual obrigatória.
5. Confirmar provisionamento, limites, custos, backup, privacidade, segunda instância e operação comercial. OpenAPI e migrations executáveis ainda não gerados.

A política de sessões concorrentes e prazo fixo, permissões detalhadas, divergências financeiras, prazo padrão de pagamento e tratamento de cancelados pagos são propostas a validar. O provedor de e-mail e MFA ficam para depois. Nenhum código ou infraestrutura foi alterado nesta revisão.

## 12. Referências técnicas oficiais

- [Cloudflare Workers — Static Assets](https://developers.cloudflare.com/workers/static-assets/)
- [Wrangler — configuração](https://developers.cloudflare.com/workers/wrangler/configuration/) e [environments](https://developers.cloudflare.com/workers/wrangler/environments/)
- [Cloudflare — bindings](https://developers.cloudflare.com/workers/runtime-apis/bindings/)
- [D1 — Database API e batch](https://developers.cloudflare.com/d1/worker-api/d1-database/) e [SQL statements](https://developers.cloudflare.com/d1/sql-api/sql-statements/)
- [D1 — Time Travel](https://developers.cloudflare.com/d1/reference/time-travel/) e [limites](https://developers.cloudflare.com/d1/platform/limits/)
- [R2 — Workers API](https://developers.cloudflare.com/r2/api/workers/workers-api-usage/)
- [Hono — Cloudflare Workers](https://hono.dev/docs/getting-started/cloudflare-workers) e [Zod OpenAPI](https://hono.dev/examples/zod-openapi)
- [Drizzle — D1](https://orm.drizzle.team/docs/sqlite/connect-cloudflare-d1) e [migrations](https://orm.drizzle.team/docs/migrations)

- [Better Auth — Session management](https://better-auth.com/docs/concepts/session-management), [Options](https://better-auth.com/docs/reference/options), [Email & Password](https://better-auth.com/docs/authentication/email-password)
- [Resend — preços](https://resend.com/pricing) (consulta 22/12/2026; opção futura, limites sujeitos a mudança).

Documentação de referência; versões finais, compatibilidade e custos serão confirmados antes da implementação.
