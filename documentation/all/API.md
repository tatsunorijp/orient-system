# Restaurant Management System — API

**Versão:** 0.4 · Contrato REST proposto (não implementado) · API v1

[Models](Models.md) · [Functionalities](Functionalities.md) · [Architecture](Architecture.md)

## 1. Convenções gerais

Base URL ilustrativa: `https://api.orientfood.com.py/api/v1`. Cada instância tem sua própria URL e DB binding; nenhuma requisição contém `tenantId` ou `restaurantId` para selecionar banco. HTTPS obrigatório. JSON UTF-8, salvo multipart e CSV. Nomes camelCase; enums e datas conforme [Models](Models.md). Dinheiro em inteiros na menor unidade (PYG sem centavos). IDs UUID. Todos os campos desconhecidos de escrita devem ser rejeitados para evitar mass assignment. Campos omitidos em PATCH não mudam; `null` limpa campos nullable. Campos calculados/servidor não são aceitos em requests. Erros têm códigos estáveis, labels podem ser localizados no frontend.

### 1.1. Respostas

Sucesso individual `200`/`201`: `{"data": {...}}`. Coleções paginadas: `{"data": [...], "pagination": {"nextCursor": null, "hasMore": false}}`. DELETE/ação sem representação: `204` sem corpo. Listas pequenas de configuração (flags/horários) não paginam. Paginação por cursor opaco, `limit` padrão 30, máximo 100; ordenação estável com desempate por ID. Busca `q` e filtros por recurso, validados pelo backend.

```json
{
  "error": {
    "code": "PRODUCT_UNAVAILABLE",
    "message": "El producto no está disponible.",
    "details": {"productId": "dc341a56-2e47-4f2c-b118-08bbd59bb501"},
    "requestId": "req-123"
  }
}
```

| HTTP | Exemplos de código |
|---|---|
| 400 | INVALID_JSON, INVALID_QUERY |
| 401 | UNAUTHENTICATED |
| 403 | FORBIDDEN, FEATURE_DISABLED, CSRF_INVALID |
| 404 | NOT_FOUND |
| 409 | VERSION_CONFLICT, INVALID_TRANSITION, IDEMPOTENCY_CONFLICT, PRODUCT_UNAVAILABLE, ORDERS_PAUSED, ORDER_PRICE_CHANGED, PAYMENT_CONFLICT, LAST_OWNER |
| 413 | FILE_TOO_LARGE |
| 415 | UNSUPPORTED_MEDIA_TYPE |
| 422 | VALIDATION_ERROR, INVALID_SCHEDULE, MINIMUM_ORDER_NOT_MET |
| 429 | RATE_LIMITED (Retry-After quando possível) |
| 500/503 | INTERNAL_ERROR, SERVICE_UNAVAILABLE |

Não incluir stack trace, credenciais, detalhes internos nem PII excessiva em erros.

### 1.2. Autenticação, autorização e concorrência

Rotas `/admin/*` são administrativas. Na fase inicial, rodar local ou proteger todo manager/API administrativa com perímetro privado validado no servidor; adaptador de ator de teste não pode existir em produção. Na fase de acesso, Better Auth, sessão opaca de 7 dias em cookie HttpOnly, Secure, SameSite=Lax host-only (proposta), `credentials: include`, CORS allow-list e Origin/CSRF. Novo login gera token independente; logout revoga servidor. Não aceitar papel/ator do cliente. Autorização e feature flags verificadas no backend, com usuário ativo, permissões atuais e regras de estado; Owner/Admin exclusivos não concedíveis. Não cachear sessão de forma que atrase revogação. `/public/*` sem login, somente dados permitidos, integração de site adiada.

Para mutações de pedidos/pagamentos, `expectedVersion` (exceto criação) e `Idempotency-Key` (UUID/string aleatória máx. 128). Retry mesmo payload/chave retorna resultado original após revalidar autorização; payload diferente ou versão conflitante = 409. Chave escopada por operação e ator. Histórico, alteração e idempotência atômicos. Campos calculados são read-only. Matriz de permissões representa contrato alvo; endpoints de acesso e flags só serão implementados na fase correspondente.

### 1.3. Tipos de resposta

Os tipos de domínio completos estão em Models.md. Estas projeções definem o contrato HTTP (campos compostos são expandidos como descrito nos modelos):

```ts
type Id = string;
type DateTime = string;
type Money = number; // inteiro seguro, menor unidade da moeda
type Envelope<T> = { data: T };
type Page<T> = { data: T[]; pagination: { nextCursor: string | null; hasMore: boolean } };
type ProductPublic = {
  id: Id; categoryId: Id | null; name: string; subtitle: string | null;
  description: string | null; imageUrl: string | null; price: Money;
  unitsPerServing: number | null; isAvailable: boolean; sortOrder: number;
};
type ProductAdmin = ProductPublic & {
  imageKey: string | null; createdAt: DateTime; updatedAt: DateTime; deletedAt: DateTime | null;
};
type UserDTO = { id: Id; name: string; email: string; role: UserRole; isActive: boolean;
  lastLoginAt: DateTime | null; createdAt: DateTime; updatedAt: DateTime };
type SessionDTO = { user: UserDTO; permissions: string[]; enabledFeatures: string[]; csrfToken?: string };
type OrderItemDTO = { id: Id; productId: Id; productName: string; quantity: number;
  unitPrice: Money; total: Money; notes: string | null };
type OrderSummary = { id: Id; orderNumber: string; customerName: string;
  status: OrderStatus; fulfillmentType: FulfillmentType; source: OrderSource;
  orderedAt: DateTime; total: Money; currency: string; scheduledAt: DateTime | null; createdAt: DateTime;
  updatedAt: DateTime; version: number; itemCount: number };
type OrderDetail = OrderSummary & { customerId: Id | null; customerPhone: string | null;
  deliveryAddress: string | null; subtotal: Money; discount: Money; deliveryFee: Money;
  notes: string | null; completedAt: DateTime | null;
  cancelledAt: DateTime | null; items: OrderItemDTO[]; paymentStatus?: PaymentStatus; paymentMethod?: PaymentMethod | null;
  paymentDueAt?: DateTime | null; paidAt?: DateTime | null; paidAmount?: Money; paymentReviewRequired?: boolean };
```

Campos financeiros de OrderDetail só presentes com `payments.read` na fase de acesso; sem endpoint de transações. `RestaurantPublic` = Restaurant sem timestamps internos, apenas perfil operacional. `CategoryPublic` = id, name, description, sortOrder. DTOs administrativos seguem Models.md, sem secrets/identificadores auth. `MediaDTO` = key, url, contentType, sizeBytes, createdAt. `WeeklyHoursDTO` = sete objetos `{dayOfWeek, intervals: TimeInterval[]}`; `ExceptionDTO` = id, date, isClosed, intervals, reason, createdAt, updatedAt. Sem variantId, WebsiteSettings ou PaymentDTO.

## 2. API pública — contrato para integração posterior

| Método e rota | Parâmetros | Retorno |
|---|---|---|
| GET `/public/storefront` | — | RestaurantPublic + configurações operacionais públicas + flags públicas |
| GET `/public/menu` | — | `{currency, categories: CategoryPublic[], products: ProductPublic[]}` |
| GET `/public/hours` | `from`, `to` (datas locais; padrão hoje até +30 dias, máximo 90 dias) | `{timezone, weeklyHours, exceptions, isOpenNow, nextOpeningAt}` |

`/public/storefront` expõe apenas `acceptsOrders`, `minimumOrderAmount`, `deliveryFee`, `defaultPreparationTimeMinutes`, métodos aceitos e flags de storefrontOrdering, delivery, pickup, dineIn, scheduledOrders e directWebOrders. Não expor configurações internas de usuários, relatórios, auditoria. Cache público curto (proposto 30s, ETag, revalidação em checkout); nunca cachear dados administrativos. `isOpenNow` é calculado no servidor e não significa que aceita novos pedidos.

Exemplo de menu (resposta completa para um catálogo ilustrativo de um item):

```json
{
  "data": {
    "currency": "PYG",
    "categories": [],
    "products": [
      {
        "id": "dc341a56-2e47-4f2c-b118-08bbd59bb501",
        "categoryId": null,
        "name": "Harumaki — 2 unidades",
        "subtitle": "2 unidades",
        "description": "Rollito primavera de verduras",
        "imageUrl": null,
        "price": 15000,
        "unitsPerServing": 2,
        "isAvailable": true,
        "sortOrder": 1
      }
    ]
  }
}
```

Se o site oferecer carrinho, poderá utilizar dados da API e abrir WhatsApp com `https://wa.me/<numero>?text=<mensagem-codificada>`. Não existe POST público de pedidos no MVP; layout e fluxo de cada site são independentes. WhatsApp não é confirmação nem canal autenticado do sistema.

## 3. Sessão e usuários — fase posterior

Better Auth montado em `/api/auth/*` (fora de `/api/v1`), protocolo nativo da versão pinada; não duplicar login/senha em endpoints próprios. Contrato final gerado após teste Workers + D1.

| Método e rota | Permissão | Request | Retorno |
|---|---|---|---|
| POST `/api/auth/sign-in/email` | Público, rate limit | `{email,password}` | Sessão Better Auth + Set-Cookie |
| POST `/api/auth/sign-out` | Sessão | Conforme Better Auth | Revoga sessão atual + limpa cookie |
| GET `/admin/session` | Sessão | — | SessionDTO |
| GET `/admin/users` | users.manage | q, role, isActive, cursor, limit | Page<UserDTO> |
| GET `/admin/users/{id}` | users.manage | — | UserDTO |
| POST `/admin/users` | users.manage | `{name,email,role}` | 201 UserDTO; ativação manual segura |
| PATCH `/admin/users/{id}` | users.manage | `{name?,isActive?}` | UserDTO |
| PUT `/admin/users/{id}/role` | admins.manage | `{role}` | UserDTO |
| GET `/admin/users/{id}/permissions` | access.manage | — | `{role,basePermissions,grantedPermissions,effectivePermissions}` |
| PUT `/admin/users/{id}/permissions` | access.manage | `{permissions:string[]}` | Mesmo objeto |

Admin só gerencia alvos USER, não promove; Owner gerencia ADMIN/USER sem remover último Owner. Criação/transferência de Owner via processo protegido, não endpoint público. Concessões só grantable, não incluem editCompleted/reopen/backdate. Recuperação manual verificada e auditada; sem endpoints públicos de reset por e-mail nesta fase. Definir fluxo exato de ativação/reset após validação do framework; não enviar senha em texto simples nem expor token de recuperação em logs. Revogar sessões em desativação/reset.

## 4. Feature flags e perfil operacional

| Método e rota | Permissão | Request | Retorno |
|---|---|---|---|
| GET `/admin/features` | features.manage | — | FeatureFlagDTO[] (fase de acesso) |
| PATCH `/admin/features/{key}` | features.manage | `{enabled:boolean}` | FeatureFlagDTO (fase de acesso) |
| GET `/admin/restaurant` | restaurant.manage | — | RestaurantAdmin |
| PATCH `/admin/restaurant` | restaurant.manage | `{name?,phoneNumber?,email?,address?,latitude?,longitude?,timezone?,locale?,currency?}` | RestaurantAdmin |
| GET `/admin/settings` | restaurant.manage | — | RestaurantSettingsDTO |
| PATCH `/admin/settings` | restaurant.manage | `{acceptsOrders?,minimumOrderAmount?,defaultPreparationTimeMinutes?,deliveryFee?,acceptedPaymentMethods?}` | RestaurantSettingsDTO |

Sem endpoints de WebsiteSettings ou logo institucional. Moeda bloqueada depois de primeiro pedido. Flags só alteráveis pelo Owner após entrega da funcionalidade; defaults de código inicialmente. Não desligar modalidades de pedidos já aceitos.

## 5. Catálogo e mídia — MVP

| Método e rota | Permissão | Request | Retorno |
|---|---|---|---|
| GET `/admin/categories` | catalog.read | `q`, `includeArchived`, cursor, limit | Page<CategoryAdmin> |
| POST `/admin/categories` | catalog.manage | `{name,description?,sortOrder?}` | 201 CategoryAdmin |
| PATCH `/admin/categories/{id}` | catalog.manage | mesmos campos opcionais | CategoryAdmin |
| DELETE `/admin/categories/{id}` | catalog.manage | — | 204; 409 se produtos ativos associados |
| GET `/admin/products` | catalog.read | `q`, `categoryId`, `isAvailable`, `includeArchived`, cursor, limit | Page<ProductAdmin> |
| GET `/admin/products/{id}` | catalog.read | — | ProductAdmin |
| POST `/admin/products` | catalog.manage | ProductCreate | 201 ProductAdmin |
| PATCH `/admin/products/{id}` | catalog.manage | ProductPatch | ProductAdmin |
| PATCH `/admin/products/{id}/availability` | catalog.availability | `{isAvailable:boolean}` | ProductAdmin |
| DELETE `/admin/products/{id}` | catalog.manage | — | 204 (soft delete) |
| POST `/admin/media` | catalog.manage | multipart `file` | 201 MediaDTO |
| DELETE `/admin/media/{key}` | mesma regra de upload, com validação de referências | key codificada | 204 ou 409 |
| GET `/public/media/{key}` | Pública | key codificada | imagem publicada, Content-Type/ETag |

```ts
type ProductCreate = { name: string; categoryId?: Id | null; subtitle?: string | null;
  description?: string | null; imageKey?: string | null; price: Money;
  unitsPerServing?: number | null; sortOrder?: number };
type ProductPatch = Partial<ProductCreate>;
```

Novo produto nasce indisponível (false), devendo ser publicado pelo endpoint de disponibilidade; isso mantém a separação de permissões. PATCH geral não aceita isAvailable. `sortOrder` default 0; opcionais default null. Não existe variantId nem array de variantes. Arquivados não são editáveis neste MVP. Imagens públicas somente se referenciadas por conteúdo publicado; para preview de uploads não publicados, oferecer leitura autenticada `GET /admin/media/{key}` com mesma permissão de upload, sem cache público.

```http
POST /api/v1/admin/products
Content-Type: application/json
X-CSRF-Token: <token>

{
  "name":"Harumaki — 4 unidades",
  "subtitle":"4 unidades",
  "description":"Rollito primavera de verduras",
  "price":28000,
  "unitsPerServing":4,
  "sortOrder":2
}
```

```json
{
  "data": {
    "id":"dc341a56-2e47-4f2c-b118-08bbd59bb502",
    "categoryId":null,"name":"Harumaki — 4 unidades","subtitle":"4 unidades",
    "description":"Rollito primavera de verduras","imageKey":null,"imageUrl":null,
    "price":28000,"unitsPerServing":4,"isAvailable":false,"sortOrder":2,
    "createdAt":"2026-12-22T15:00:00Z","updatedAt":"2026-12-22T15:00:00Z","deletedAt":null
  }
}
```

## 6. Horários — MVP

| Método e rota | Permissão | Request | Retorno |
|---|---|---|---|
| GET `/admin/hours/weekly` | hours.manage | — | WeeklyHoursDTO |
| PUT `/admin/hours/weekly` | hours.manage | `{days: WeeklyHoursDTO}` (sete dias únicos) | WeeklyHoursDTO |
| GET `/admin/hours/exceptions` | hours.manage | `from`, `to`, cursor, limit | Page<ExceptionDTO> |
| PUT `/admin/hours/exceptions/{date}` | hours.manage | `{isClosed,intervals,reason?}` | ExceptionDTO (201 se nova) |
| DELETE `/admin/hours/exceptions/{date}` | hours.manage | — | 204 |

```json
{
  "days": [
    {"dayOfWeek":1,"intervals":[]},
    {"dayOfWeek":2,"intervals":[{"opensAt":"11:00","closesAt":"14:00","closesNextDay":false},{"opensAt":"19:00","closesAt":"22:00","closesNextDay":false}]},
    {"dayOfWeek":3,"intervals":[{"opensAt":"19:00","closesAt":"22:00","closesNextDay":false}]},
    {"dayOfWeek":4,"intervals":[{"opensAt":"19:00","closesAt":"22:00","closesNextDay":false}]},
    {"dayOfWeek":5,"intervals":[{"opensAt":"19:00","closesAt":"00:30","closesNextDay":true}]},
    {"dayOfWeek":6,"intervals":[{"opensAt":"19:00","closesAt":"22:00","closesNextDay":false}]},
    {"dayOfWeek":7,"intervals":[]}
  ]
}
```

Exemplo de exceção: PUT `/admin/hours/exceptions/2026-12-25` com `{"isClosed":true,"intervals":[],"reason":"Navidad"}`. Horários acima são fictícios, não configuração real do Orient Food. Validação de intervalos conforme Models.md.

## 7. Clientes — MVP

| Método e rota | Permissão | Request | Retorno |
|---|---|---|---|
| GET `/admin/customers` | customers.read | `q`, cursor, limit | Page<CustomerDTO> |
| GET `/admin/customers/{id}` | customers.read | — | CustomerDTO |
| POST `/admin/customers` | customers.manage | `{name,phoneNumber?,email?,notes?}` | 201 CustomerDTO |
| PATCH `/admin/customers/{id}` | customers.manage | campos acima opcionais | CustomerDTO |
| GET `/admin/customers/{id}/orders` | customers.read + orders.read | cursor, limit | Page<OrderSummary> |

Não há DELETE até definição da política de retenção/anonimização. Telefone normalizado e único se preenchido. Pedido aceita customerId nulo; operador sem customers.read pode digitar snapshot diretamente, sem acesso ao diretório de clientes.

## 8. Pedidos — operação inicial

| Método e rota | Permissão alvo | Request | Retorno |
|---|---|---|---|
| GET `/admin/orders` | orders.read | status, fulfillmentType, source, from, to, dateField, scheduledOnly, q, cursor, limit | Page<OrderSummary> |
| POST `/admin/orders` | orders.create; orders.backdate se dia anterior | OrderCreate + Idempotency-Key | 201 OrderDetail |
| GET `/admin/orders/{id}` | orders.read | — | OrderDetail |
| PATCH `/admin/orders/{id}` | orders.update; orders.editCompleted se COMPLETED | OrderPatch + Idempotency-Key | OrderDetail |
| POST `/admin/orders/{id}/transition` | orders.transition (ou orders.cancel) | `{status,expectedVersion,reason?}` + Idempotency-Key | OrderDetail |
| POST `/admin/orders/{id}/reopen` | orders.reopen (Admin/Owner) | `{expectedVersion,reason}` + Idempotency-Key | OrderDetail |
| GET `/admin/orders/{id}/history` | orders.read | cursor, limit | Page<StatusHistoryDTO> |

`dateField` = orderedAt (default), createdAt, scheduledAt, completedAt; from/to datas locais inclusivas convertidas em intervalos UTC semiabertos. status repetível. `orderedAt` opcional, default agora; dia anterior só Admin/Owner com motivo; não futuro. Backend não aceita preço/total/status/createdAt do cliente. Criação RECEIVED; source MANUAL/WHATSAPP/PHONE/IN_PERSON. WEB reservado à evolução. Desconto exige orders.discount; vincular customerId exige customers.read. `deliveryFee` opcional, default configuração, zero para retirada/consumo. Pedido histórico pode exigir exceção auditada de regras atuais de horário/disponibilidade. Somente Admin/Owner podem editar COMPLETED ou reabrir, mesmo com grants de User. CANCELLED não editável. Edição de ativos por todos os papéis; manter snapshots de linhas existentes e pagamento registrado.

```ts
type OrderCreate = {
  customerId?: Id | null; customerName: string; customerPhone?: string | null;
  fulfillmentType: FulfillmentType; source: 'MANUAL'|'WHATSAPP'|'PHONE'|'IN_PERSON';
  deliveryAddress?: string | null; notes?: string | null; scheduledAt?: DateTime | null;
  orderedAt?: DateTime; backdateReason?: string; discount?: Money; deliveryFee?: Money;
  paymentMethod?: PaymentMethod | null; paymentDueAt?: DateTime | null;
  items: { productId: Id; quantity: number; notes?: string | null }[];
};
type OrderPatch = {
  expectedVersion: number; customerId?: Id | null; customerName?: string;
  customerPhone?: string | null; deliveryAddress?: string | null; notes?: string | null;
  fulfillmentType?: FulfillmentType; scheduledAt?: DateTime | null; discount?: Money;
  deliveryFee?: Money; reason?: string;
  items?: { id?: Id; productId: Id; quantity: number; notes?: string | null }[];
};
```

Campos financeiros da criação exigem `payments.record` quando preenchidos na fase de acesso. PATCH items substitui coleção completa; id existente deve pertencer ao pedido e preservar productId/preço/nome; linha nova omite id. Mudança de modalidade em OUT_FOR_DELIVERY que invalide estado requer correção atômica para READY com motivo, histórico e orders.transition. Reabertura é endpoint explícito, retorna RECEIVED, limpa completedAt e conserva pagamento. Cancelamento e edição COMPLETED exigem motivo. Não há DELETE. Proteger histórico e idempotência com versão.

### 8.1. Criar pedido manual

```http
POST /api/v1/admin/orders
Content-Type: application/json
Idempotency-Key: 126-unique-key

{"customerName":"María","fulfillmentType":"PICKUP","source":"WHATSAPP","items":[{"productId":"dc341a56-2e47-4f2c-b118-08bbd59bb501","quantity":2}]}
```

Resposta 201 ilustrativa, com permissão financeira (todos os valores calculados no servidor):

```json
{"data":{"id":"9bd63a6f-dade-4a3c-930e-90a02b67dc14","orderNumber":"0126","customerName":"María","customerId":null,"customerPhone":null,"deliveryAddress":null,"status":"RECEIVED","source":"WHATSAPP","fulfillmentType":"PICKUP","subtotal":30000,"discount":0,"deliveryFee":0,"total":30000,"currency":"PYG","paymentMethod":null,"paymentStatus":"PENDING","paymentDueAt":null,"paidAt":null,"paidAmount":0,"paymentReviewRequired":false,"scheduledAt":null,"orderedAt":"2026-12-22T18:00:00Z","createdAt":"2026-12-22T18:00:00Z","updatedAt":"2026-12-22T18:00:00Z","completedAt":null,"cancelledAt":null,"notes":null,"version":1,"itemCount":1,"items":[{"id":"8480c237-6749-460a-a4b0-7b91aaae2e12","productId":"dc341a56-2e47-4f2c-b118-08bbd59bb501","productName":"Harumaki — 2 unidades","quantity":2,"unitPrice":15000,"total":30000,"notes":null}]}}
```

### 8.2. Operações especiais

```http
POST /api/v1/admin/orders/{id}/reopen
Idempotency-Key: reopen-126-unique
Content-Type: application/json

{"expectedVersion":5,"reason":"Corrección solicitada por el cliente"}
```

200 OrderDetail (RECEIVED, completedAt null, version 6). Para cadastro retroativo, POST OrderCreate com `orderedAt:"2026-12-20T20:00:00Z"` e `backdateReason:"Registro de pedido anterior"`. User recebe 403 nas duas ações e em PATCH de COMPLETED; conflito de versão 409.

## 9. Pagamentos — no próprio pedido

| Método e rota | Permissão alvo | Request | Retorno |
|---|---|---|---|
| PATCH `/admin/orders/{id}/payment` | payments.record | `{expectedVersion,paymentMethod?,paymentDueAt?}` + Idempotency-Key | OrderDetail |
| POST `/admin/orders/{id}/payment/confirm` | payments.record | `{expectedVersion,paymentMethod}` + Idempotency-Key | OrderDetail |
| POST `/admin/orders/{id}/payment/reconcile` | Admin/Owner + payments.record | `{expectedVersion,paidAmount,paymentMethod,paidAt,reason}` + Idempotency-Key | OrderDetail |

PATCH altera método/prazo enquanto não recebido, não status ou valor. Confirm registra valor integral atual no servidor e paidAt atual, somente pedido não cancelado e sem recebimento anterior. Para pedido COMPLETED, edição de dados financeiros exige Admin/Owner conforme regra de edição finalizada. Reconciliação é operação manual excepcional (inclusive cancelados pagos), exige motivo e validação de valor/data; não movimenta dinheiro. Não criar transação nem aceitar valor arbitrário na confirmação normal. Métodos configurados; `paymentStatus` e `paymentReviewRequired` derivados conforme Models.md. Sem endpoint de estorno ou pagamento parcial.

```http
POST /api/v1/admin/orders/{id}/payment/confirm
Idempotency-Key: payment-126-unique
Content-Type: application/json

{"expectedVersion":2,"paymentMethod":"BANK_TRANSFER"}
```

200 OrderDetail com `paymentStatus: "PAID"`, `paidAmount: 30000`, `paidAt` instante do servidor e version 3. Se total depois mudar para 45000, paidAmount continua 30000, status PENDING/OVERDUE e paymentReviewRequired true. Segunda confirmação não sobrescreve recebimento; 409 PAYMENT_CONFLICT. Relatórios preservam snapshot até reconciliação auditada.

## 10. Dashboard e relatórios — operação inicial

| Método e rota | Permissão alvo | Parâmetros | Retorno |
|---|---|---|---|
| GET `/admin/dashboard/orders` | orders.read | date local (hoje default) | `{date,countsByStatus,activeCount,receivedCount}` |
| GET `/admin/reports/finance` | finance.read + financeReports | from,to (datas locais, máximo 366 dias) | FinanceReportDTO |
| GET `/admin/audit` | audit.read | from,to,action,resourceType,resourceId,cursor,limit | Page<AuditDTO> |
| GET `/admin/reports/finance/export` | finance.read + reports.export | from,to | CSV (evolução) |

```ts
type FinanceReportDTO = {
  currency: string; timezone: string; from: string; to: string;
  completedSales: Money; receipts: Money; completedOrders: number; cancelledOrders: number;
  averageTicket: Money | null;
  daily: {date:string; completedSales:Money; receipts:Money}[];
  byPaymentMethod: {method:PaymentMethod; receipts:Money}[];
  currentOutstanding: Money; currentOverdue: Money; paymentReviewCount: number;
};
```

Vendas por completedAt atual; recebimentos por paidAt e paidAmount atuais, inclusive cancelados pagos sinalizados para revisão. currentOutstanding/currentOverdue/paymentReviewCount são visão atual de todos os pedidos, não saldo histórico na data de corte; cancelados excluídos do saldo. Correções/reaberturas podem mudar relatórios passados; audit log preserva eventos, não substitui contabilidade. Dias sem movimento = 0, averageTicket null se sem concluídos. Não expor métricas financeiras sem autorização. Exportação futura protege contra formula injection.

## 11. Evolução: pedido direto no site (não implementar no MVP)

POST `/public/orders` habilitado somente após entrega da funcionalidade e com flags storefrontOrdering + directWebOrders, rate limit/anti-bot, idempotência e validação de horário/disponibilidade/modalidade. Request: customerName, customerPhone, fulfillmentType, deliveryAddress?, notes?, scheduledAt?, items [{productId,quantity,notes?}]. Sem preço/desconto/status/source/role. Retorno 201 `{"data":{"orderNumber":"0126","status":"PENDING_CONFIRMATION","total":56000,"currency":"PYG"}}`. Não expor dados pessoais, ID interno ou endpoint GET enumerável. Confirmação por funcionário. O estado PENDING_CONFIRMATION seria adicionado apenas nessa evolução, não faz parte do enum atual. Política para cotação/consentimento e autenticação de canal futuro a validar. WhatsApp Cloud API e IA não têm endpoints nesta versão.

## 12. Operação e contratos

GET `/healthz` retorna `200 {"status":"ok"}` ou 503, sem detalhes internos; readiness autenticada ao operador em ferramenta de infraestrutura, não API pública. OpenAPI 3.1 será gerado de schemas Zod e publicado como artefato versionado para o site (não expor docs administrativas em produção sem autenticação). API v1 segue compatibilidade aditiva; breaking changes exigem nova versão e janela de migração. Exemplos são propostas, não chamadas executadas. Escrever testes de contrato, autorização por endpoint e exemplos de erro antes de integrar o frontend.
